import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { BookingWorkflowEngine } from '../src/modules/BookingWorkflowEngine.js';
import { CloudBrowserAgent } from '../src/modules/CloudBrowserAgent.js';
import {
  redactSensitiveUrl,
  type RemoteBrowserProvider,
  type RemoteSessionHandle,
} from '../src/modules/RemoteBrowserProvider.js';

function createMockRemoteProvider(options?: {
  failCreate?: boolean;
  remoteStatus?: RemoteSessionHandle['status'];
}): {
  provider: RemoteBrowserProvider;
  createdContexts: string[];
  closedSessions: string[];
} {
  let ctxSeq = 0;
  let sessSeq = 0;
  const createdContexts: string[] = [];
  const closedSessions: string[] = [];

  const provider: RemoteBrowserProvider = {
    name: 'mock-browserbase',
    async createContext(label: string) {
      ctxSeq += 1;
      const contextId = `ctx-${ctxSeq}-${label}`;
      createdContexts.push(contextId);
      return { contextId };
    },
    async createSession(input) {
      if (options?.failCreate) {
        throw new Error('Browserbase API HTTP 503: Provider outage');
      }
      sessSeq += 1;
      const providerSessionId = `bb-sess-${sessSeq}`;
      return {
        providerName: 'mock-browserbase',
        providerSessionId,
        contextId: input.contextId ?? null,
        wsEndpoint: `wss://connect.browserbase.mock/${providerSessionId}?apiKey=secret-cdp-token`,
        status: 'RUNNING',
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      };
    },
    async getSessionStatus(providerSessionId) {
      return {
        status: options?.remoteStatus ?? 'RUNNING',
        wsEndpoint: `wss://connect.browserbase.mock/${providerSessionId}?apiKey=secret-cdp-token`,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      };
    },
    async getLiveViewUrl(providerSessionId) {
      return {
        liveViewUrl: `https://live.browserbase.mock/debug/${providerSessionId}?token=short-lived`,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      };
    },
    async closeSession(providerSessionId) {
      closedSessions.push(providerSessionId);
    },
  };

  return { provider, createdContexts, closedSessions };
}

test('RemoteBrowserProvider + CloudBrowserAgent: creation, CDP reconnect, restart recovery, live view auth, 2-account isolation, expiry, and outage fallback', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-remote-browser-'));
  const dbPath = path.join(tmpDir, 'remote.db');

  try {
    const db = getDatabase(dbPath);
    const repo = new DataRepository(db);
    const mock = createMockRemoteProvider();
    let cdpConnectCount = 0;

    const cdpConnector = async (wsEndpoint: string) => {
      cdpConnectCount += 1;
      assert.match(wsEndpoint, /^wss:\/\/connect\.browserbase\.mock\//);
      return {
        goto: async (url: string) => ({
          statusCode: 200,
          title: 'TTD Portal - OTP Required',
          html: `<html><head><title>TTD Portal</title></head><body><p>Enter OTP for ${url}</p></body></html>`,
          screenshotBase64: 'ZmFrZS1wbmc=',
        }),
        close: async () => undefined,
      };
    };

    const agent1 = new CloudBrowserAgent(repo, { provider: mock.provider, cdpConnector });

    // 1. Remote session creation + 5. Two-account context isolation
    const sPrimary = await agent1.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-1',
      ttdAccountId: 'acct-primary',
      accountRole: 'PRIMARY_ACCOUNT',
      targetUrl: 'https://ttdevasthanams.ap.gov.in/',
    });
    const sSecondary = await agent1.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-2',
      ttdAccountId: 'acct-secondary',
      accountRole: 'SECONDARY_ACCOUNT',
      targetUrl: 'https://ttdevasthanams.ap.gov.in/',
    });

    assert.equal(sPrimary.mode, 'playwright-remote-cdp');
    assert.equal(sSecondary.mode, 'playwright-remote-cdp');
    assert.notEqual(sPrimary.contextId, sSecondary.contextId);
    assert.equal(mock.createdContexts.length, 2);

    // Ensure raw wsEndpoint is NEVER persisted in Firestore/repo records
    const persistedRaw = JSON.stringify(await agent1.getSession(sPrimary.id));
    assert.equal(persistedRaw.includes('secret-cdp-token'), false);
    assert.equal(persistedRaw.includes('wss://'), false);

    // 6. OTP/CAPTCHA pause and resume via CDP
    const navigated = await agent1.navigateAndInspect(sPrimary.id);
    assert.equal(navigated.status, 'PAUSED_FOR_HUMAN');
    assert.equal(navigated.pauseReason, 'OTP_REQUIRED');
    assert.equal(cdpConnectCount, 1);

    // 4. Live-view authorization (owner allowed; non-owner rejected)
    const lv = await agent1.getAuthorizedLiveView(sPrimary.id, 'owner-1');
    assert.match(lv.liveViewUrl, /^https:\/\/live\.browserbase\.mock\/debug\//);
    await assert.rejects(
      () => agent1.getAuthorizedLiveView(sPrimary.id, 'intruder-uid'),
      /Unauthorized/
    );

    // 2 & 3. Cloud Run restart recovery + CDP reconnection
    const restartedAgent = new CloudBrowserAgent(repo, { provider: mock.provider, cdpConnector });
    const reconnected = await restartedAgent.reconnectSession(sPrimary.id, 'owner-1');
    assert.equal(reconnected.status, 'PAUSED_FOR_HUMAN');
    assert.equal(cdpConnectCount, 2);

    const resumed = await restartedAgent.resumeAfterHuman(sPrimary.id, { notes: 'OTP verified by user' });
    assert.equal(resumed.status, 'ACTIVE');
    assert.equal(resumed.pauseReason, null);

    // 7. Expired remote session handling
    const expiredMock = createMockRemoteProvider({ remoteStatus: 'TIMED_OUT' });
    const agentExpired = new CloudBrowserAgent(repo, { provider: expiredMock.provider, cdpConnector });
    const expiredSession = await agentExpired.reconnectSession(sSecondary.id, 'owner-1');
    assert.equal(expiredSession.status, 'EXPIRED');
    await assert.rejects(
      () => agentExpired.getAuthorizedLiveView(sSecondary.id, 'owner-1'),
      /EXPIRED/
    );

    // 8. Provider outage -> graceful MANUAL_HANDOFF fallback
    const outageMock = createMockRemoteProvider({ failCreate: true });
    const agentOutage = new CloudBrowserAgent(repo, { provider: outageMock.provider });
    const fallbackSession = await agentOutage.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-3',
      ttdAccountId: 'acct-primary',
      accountRole: 'PRIMARY_ACCOUNT',
      targetUrl: 'https://ttdevasthanams.ap.gov.in/',
    });
    assert.equal(fallbackSession.mode, 'manual-handoff');
    assert.equal(fallbackSession.status, 'MANUAL_HANDOFF');
    assert.equal(fallbackSession.liveViewAvailable, false);

    // 9. Booking approval safeguards remain intact
    const workflowEngine = new BookingWorkflowEngine(repo);
    const wf = await workflowEngine.createWorkflow({
      ownerId: 'owner-1',
      serviceId: 'suprabhatam',
      serviceName: 'Suprabhatam',
      ttdAccountId: 'acct-primary',
      ttdAccountName: 'Primary TTD',
    });
    await assert.rejects(
      () => workflowEngine.transition(wf.workflowId, 'BOOKING_SUBMITTED', 'Attempt without approval'),
      /Explicit user approval is required/
    );

    // Redaction check
    assert.equal(
      redactSensitiveUrl('https://api.example.com?apiKey=abc123&ok=1'),
      'https://api.example.com?apiKey=[REDACTED]&ok=1'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
