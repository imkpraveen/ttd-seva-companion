import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { AccountSafetyLockManager } from '../src/modules/AccountSafetyLockManager.js';
import { CloudBrowserAgent } from '../src/modules/CloudBrowserAgent.js';

function startSafetyMockPortal(): Promise<{
  server: http.Server;
  baseUrl: string;
  requestCounts: Record<string, number>;
}> {
  const requestCounts: Record<string, number> = {};
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = req.url || '/';
      requestCounts[url] = (requestCounts[url] ?? 0) + 1;

      if (url === '/403') {
        res.writeHead(403, { 'Content-Type': 'text/html' });
        res.end('<html><body>Access Denied by WAF</body></html>');
        return;
      }
      if (url === '/429') {
        res.writeHead(429, { 'Content-Type': 'text/html' });
        res.end('<html><body>Too Many Requests - Rate Limit Exceeded</body></html>');
        return;
      }
      if (url === '/suspicious') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Suspicious activity detected on your account.</body></html>');
        return;
      }
      if (url === '/captcha') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>Please solve CAPTCHA to continue.</body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><head><title>TTD Portal</title></head><body>Normal Portal Page</body></html>');
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind safety mock server');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, requestCounts });
    });
  });
}

test('TTD_ACCOUNT_SAFETY_LOCK: 403/429 zero-retry lock, restart persistence, 2-account isolation, and manual review gate', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-safety-lock-'));
  const dbPath = path.join(tmpDir, 'safety.db');
  const { server, baseUrl, requestCounts } = await startSafetyMockPortal();
  const lockNotifications: string[] = [];

  try {
    const db = getDatabase(dbPath);
    const repo = new DataRepository(db);
    const safetyLocks = new AccountSafetyLockManager(repo, (lock) => {
      lockNotifications.push(`${lock.accountRole}:${lock.trigger}`);
    });
    const browser = new CloudBrowserAgent(repo, { safetyLocks, allowHttpInspector: true });

    // 1. HTTP 403 triggers TTD_ACCOUNT_SAFETY_LOCK on PRIMARY_ACCOUNT with ZERO retries
    const sPrimary = await browser.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-p1',
      ttdAccountId: 'acct-primary',
      accountRole: 'PRIMARY_ACCOUNT',
      targetUrl: `${baseUrl}/403`,
    });
    const after403 = await browser.navigateAndInspect(sPrimary.id);
    assert.equal(after403.status, 'MANUAL_HANDOFF');
    assert.equal(after403.lastError, 'TTD_ACCOUNT_SAFETY_LOCK:HTTP_403');
    assert.equal(requestCounts['/403'], 1, 'Must never retry after HTTP 403');
    assert.equal(lockNotifications.includes('PRIMARY_ACCOUNT:HTTP_403'), true);

    // 2. Primary and Secondary locks remain isolated (SECONDARY_ACCOUNT still works!)
    const sSecondary = await browser.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-s1',
      ttdAccountId: 'acct-secondary',
      accountRole: 'SECONDARY_ACCOUNT',
      targetUrl: `${baseUrl}/ok`,
    });
    const okSecondary = await browser.navigateAndInspect(sSecondary.id);
    assert.equal(okSecondary.status, 'ACTIVE');

    // 3. HTTP 429 triggers TTD_ACCOUNT_SAFETY_LOCK on SECONDARY_ACCOUNT with ZERO retries
    const after429 = await browser.navigateAndInspect(sSecondary.id, `${baseUrl}/429`);
    assert.equal(after429.lastError, 'TTD_ACCOUNT_SAFETY_LOCK:HTTP_429');
    assert.equal(requestCounts['/429'], 1, 'Must never retry after HTTP 429');

    // 4. Safety lock survives simulated server restart
    const restartedSafetyLocks = new AccountSafetyLockManager(repo);
    const restartedBrowser = new CloudBrowserAgent(repo, { safetyLocks: restartedSafetyLocks, allowHttpInspector: true });
    await assert.rejects(
      () =>
        restartedBrowser.createSession({
          ownerId: 'owner-1',
          workflowId: 'wf-p2',
          ttdAccountId: 'acct-primary',
          accountRole: 'PRIMARY_ACCOUNT',
          targetUrl: `${baseUrl}/ok`,
        }),
      /TTD_ACCOUNT_SAFETY_LOCK active for PRIMARY_ACCOUNT/
    );
    await assert.rejects(
      () => restartedBrowser.resumeAfterHuman(sPrimary.id),
      /TTD_ACCOUNT_SAFETY_LOCK active for PRIMARY_ACCOUNT/
    );
    await assert.rejects(
      () => restartedBrowser.reconnectSession(sPrimary.id, 'owner-1'),
      /TTD_ACCOUNT_SAFETY_LOCK active for PRIMARY_ACCOUNT/
    );

    // 5. Manual review is required before resuming
    await assert.rejects(
      () =>
        restartedSafetyLocks.clearLock({
          ownerId: 'owner-1',
          ttdAccountId: 'acct-primary',
          manualReviewConfirmed: false,
          reviewNotes: 'Trying to bypass',
        }),
      /Explicit manual review confirmation is required/
    );

    const cleared = await restartedSafetyLocks.clearLock({
      ownerId: 'owner-1',
      ttdAccountId: 'acct-primary',
      manualReviewConfirmed: true,
      reviewNotes: 'Verified primary TTD account login manually in official browser; safe to resume.',
    });
    assert.equal(cleared.locked, false);

    // After explicit manual review, primary can create a new session again
    const sPrimaryResumed = await restartedBrowser.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-p3',
      ttdAccountId: 'acct-primary',
      accountRole: 'PRIMARY_ACCOUNT',
      targetUrl: `${baseUrl}/ok`,
    });
    assert.equal(sPrimaryResumed.status, 'CREATED');

    // 6. Repeated CAPTCHA escalation triggers CAPTCHA_ESCALATION lock
    await restartedBrowser.navigateAndInspect(sPrimaryResumed.id, `${baseUrl}/captcha`);
    const escalated = await restartedBrowser.navigateAndInspect(sPrimaryResumed.id, `${baseUrl}/captcha`);
    assert.equal(escalated.lastError, 'TTD_ACCOUNT_SAFETY_LOCK:CAPTCHA_ESCALATION');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Zero-Cost Default: CloudBrowserAgent defaults to MANUAL_HANDOFF and sends zero HTTP requests to booking portal', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-zero-cost-'));
  const dbPath = path.join(tmpDir, 'zero-cost.db');
  const { server, baseUrl, requestCounts } = await startSafetyMockPortal();

  try {
    const db = getDatabase(dbPath);
    const repo = new DataRepository(db);
    const defaultAgent = new CloudBrowserAgent(repo);

    const primarySession = await defaultAgent.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-zc-1',
      ttdAccountId: 'acct-primary',
      accountRole: 'PRIMARY_ACCOUNT',
      targetUrl: `${baseUrl}/ok`,
    });
    const inspected = await defaultAgent.navigateAndInspect(primarySession.id);

    assert.equal(primarySession.mode, 'manual-handoff');
    assert.equal(primarySession.status, 'MANUAL_HANDOFF');
    assert.equal(primarySession.providerName, null);
    assert.equal(primarySession.liveViewAvailable, false);
    assert.equal(inspected.status, 'MANUAL_HANDOFF');
    assert.equal(requestCounts['/ok'] ?? 0, 0, 'Production default must NEVER send HTTP requests to TTD booking portal');

    const secondarySession = await defaultAgent.createSession({
      ownerId: 'owner-1',
      workflowId: 'wf-zc-2',
      ttdAccountId: 'acct-secondary',
      accountRole: 'SECONDARY_ACCOUNT',
      targetUrl: `${baseUrl}/ok`,
    });
    assert.equal(secondarySession.accountRole, 'SECONDARY_ACCOUNT');
    assert.equal(secondarySession.mode, 'manual-handoff');

    // Persists across simulated restart
    const restarted = new CloudBrowserAgent(repo);
    const recovered = await restarted.getSession(primarySession.id);
    assert.equal(recovered?.status, 'MANUAL_HANDOFF');
    assert.equal(recovered?.ttdAccountId, 'acct-primary');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
