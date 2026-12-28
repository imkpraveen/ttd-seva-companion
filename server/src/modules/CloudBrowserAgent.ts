import crypto from 'node:crypto';
import type { DataRepository } from '../db/repository.js';
import { logger } from '../utils/logger.js';
import {
  AccountSafetyLockManager,
  detectSafetyThreat,
} from './AccountSafetyLockManager.js';
import {
  createRemoteBrowserProviderFromEnv,
  redactSensitiveUrl,
  type RemoteBrowserProvider,
} from './RemoteBrowserProvider.js';

export type HumanPauseReason =
  | 'AUTHENTICATION_REQUIRED'
  | 'OTP_REQUIRED'
  | 'CAPTCHA_REQUIRED'
  | 'USER_ACTION_REQUIRED';

export type BrowserSessionStatus =
  | 'CREATED'
  | 'NAVIGATING'
  | 'PAUSED_FOR_HUMAN'
  | 'ACTIVE'
  | 'PAYMENT_HANDOFF'
  | 'COMPLETED'
  | 'MANUAL_HANDOFF'
  | 'EXPIRED'
  | 'CLOSED'
  | 'FAILED';

export type AccountRole = 'PRIMARY_ACCOUNT' | 'SECONDARY_ACCOUNT';

export interface BrowserDomSnapshot {
  url: string;
  title: string;
  statusCode: number | null;
  detectedPrompt: HumanPauseReason | null;
  availableDates: string[];
  bookingReference: string | null;
  displayedAmountInr: number | null;
  textExcerpt: string;
}

export interface CloudBrowserSession {
  id: string;
  ownerId: string;
  workflowId: string;
  ttdAccountId: string;
  accountRole: AccountRole;
  mode: 'playwright-remote-cdp' | 'playwright-local' | 'http-dom-inspector' | 'manual-handoff';
  providerName: string | null;
  providerSessionId: string | null;
  contextId: string | null;
  liveViewAvailable: boolean;
  captchaHits?: number;
  status: BrowserSessionStatus;
  pauseReason: HumanPauseReason | null;
  pauseMessage: string | null;
  currentUrl: string;
  targetUrl: string;
  lastScreenshotBase64: string | null;
  lastDomSnapshot: BrowserDomSnapshot | null;
  cookiesIsolated: boolean;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
}

export interface LivePlaywrightHandle {
  close: () => Promise<void>;
  goto: (url: string) => Promise<{ statusCode: number | null; title: string; html: string; screenshotBase64: string | null }>;
}

export type CdpConnector = (wsEndpoint: string) => Promise<LivePlaywrightHandle>;

const SESSION_TTL_MS = 30 * 60 * 1000;

function nowIso(): string {
  return new Date().toISOString();
}

function futureIso(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

function sessionStorageKey(sessionId: string): string {
  return `browser_${sessionId}`;
}

function contextStorageKey(ownerId: string, ttdAccountId: string): string {
  return `ctx_${ownerId}_${ttdAccountId}`;
}

export function inspectHtmlForState(url: string, html: string, statusCode: number | null): BrowserDomSnapshot {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : url;
  const plainText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = plainText.toLowerCase();
  let detectedPrompt: HumanPauseReason | null = null;
  if (lower.includes('captcha') || lower.includes('verify you are human')) {
    detectedPrompt = 'CAPTCHA_REQUIRED';
  } else if (lower.includes('enter otp') || lower.includes('one time password') || lower.includes('otp required')) {
    detectedPrompt = 'OTP_REQUIRED';
  } else if (lower.includes('sign in') || lower.includes('login required') || lower.includes('authenticate')) {
    detectedPrompt = 'AUTHENTICATION_REQUIRED';
  }

  const dateMatches = Array.from(new Set(plainText.match(/\b202[6-9]-\d{2}-\d{2}\b/g) ?? []));
  const refMatch = plainText.match(/\b(?:TTD|SEVA|DARSHAN|REF)[-_]?[A-Z0-9]{5,14}\b/i);
  const amountMatch = plainText.match(/(?:₹|Rs\.?|INR)\s*([0-9]{2,6}(?:\.[0-9]{1,2})?)/i);

  return {
    url,
    title,
    statusCode,
    detectedPrompt,
    availableDates: dateMatches.slice(0, 15),
    bookingReference: refMatch ? refMatch[0].toUpperCase() : null,
    displayedAmountInr: amountMatch ? Number(amountMatch[1]) : null,
    textExcerpt: plainText.slice(0, 600),
  };
}

export class CloudBrowserAgent {
  private readonly liveHandles = new Map<string, LivePlaywrightHandle>();
  private readonly wsEndpoints = new Map<string, string>(); // Ephemeral in-memory only; never persisted to Firestore
  private readonly provider: RemoteBrowserProvider | null;
  private readonly cdpConnector?: CdpConnector;
  private readonly allowHttpInspector: boolean;
  readonly safetyLocks: AccountSafetyLockManager;

  constructor(
    private readonly repo: DataRepository,
    options?: {
      provider?: RemoteBrowserProvider | null;
      cdpConnector?: CdpConnector;
      safetyLocks?: AccountSafetyLockManager;
      allowHttpInspector?: boolean;
    }
  ) {
    // Zero-cost default: never initialize Browserbase or attempt remote CDP unless explicitly injected
    this.provider = options?.provider ?? null;
    this.cdpConnector = options?.cdpConnector;
    this.allowHttpInspector = options?.allowHttpInspector === true;
    this.safetyLocks = options?.safetyLocks ?? new AccountSafetyLockManager(repo);
  }

  private async getOrCreateAccountContext(
    ownerId: string,
    ttdAccountId: string,
    accountRole: AccountRole
  ): Promise<string | null> {
    if (!this.provider) return null;
    const key = contextStorageKey(ownerId, ttdAccountId);
    const existing = await this.repo.getBookingSession<{ contextId: string; ttdAccountId: string }>(key);
    if (existing?.contextId && existing.ttdAccountId === ttdAccountId) {
      return existing.contextId;
    }
    const created = await this.provider.createContext(`${accountRole}_${ttdAccountId}`);
    await this.repo.saveBookingSession(
      key,
      ownerId,
      ttdAccountId,
      'CONTEXT_ACTIVE',
      { contextId: created.contextId, ttdAccountId, accountRole },
      nowIso()
    );
    return created.contextId;
  }

  async createSession(input: {
    ownerId: string;
    workflowId: string;
    ttdAccountId: string;
    accountRole: AccountRole;
    targetUrl: string;
  }): Promise<CloudBrowserSession> {
    if (await this.safetyLocks.isLocked(input.ownerId, input.ttdAccountId)) {
      throw new Error(
        `TTD_ACCOUNT_SAFETY_LOCK active for ${input.accountRole}. Automated browser sessions are blocked until manual review.`
      );
    }
    const id = crypto.randomUUID();
    const ts = nowIso();
    let mode: CloudBrowserSession['mode'] = this.allowHttpInspector ? 'http-dom-inspector' : 'manual-handoff';
    let providerName: string | null = null;
    let providerSessionId: string | null = null;
    let contextId: string | null = null;
    let liveViewAvailable = false;
    let status: BrowserSessionStatus = this.allowHttpInspector ? 'CREATED' : 'MANUAL_HANDOFF';
    let pauseReason: HumanPauseReason | null = this.allowHttpInspector ? null : 'USER_ACTION_REQUIRED';
    let pauseMessage: string | null = this.allowHttpInspector
      ? null
      : `Manual handoff ready for ${input.accountRole}: open the official TTD portal in your Android or desktop browser. Login, OTP, CAPTCHA, submission, and payment remain manual.`;
    let lastError: string | null = null;
    let expiresAt = futureIso(SESSION_TTL_MS);

    if (this.provider) {
      try {
        contextId = await this.getOrCreateAccountContext(input.ownerId, input.ttdAccountId, input.accountRole);
        const remote = await this.provider.createSession({ contextId: contextId ?? undefined, keepAlive: true });
        mode = 'playwright-remote-cdp';
        status = 'CREATED';
        pauseReason = null;
        pauseMessage = null;
        providerName = remote.providerName;
        providerSessionId = remote.providerSessionId;
        expiresAt = remote.expiresAt;
        liveViewAvailable = true;
        this.wsEndpoints.set(id, remote.wsEndpoint);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('Remote browser provider unavailable; falling back to manual handoff', {
          sessionId: id,
          accountRole: input.accountRole,
          error: redactSensitiveUrl(msg),
        });
        mode = 'manual-handoff';
        status = 'MANUAL_HANDOFF';
        pauseReason = 'USER_ACTION_REQUIRED';
        pauseMessage = 'Remote browser provider unavailable. Open the official TTD portal directly on your device.';
        lastError = msg;
      }
    }

    const session: CloudBrowserSession = {
      id,
      ownerId: input.ownerId,
      workflowId: input.workflowId,
      ttdAccountId: input.ttdAccountId,
      accountRole: input.accountRole,
      mode,
      providerName,
      providerSessionId,
      contextId,
      liveViewAvailable,
      status,
      pauseReason,
      pauseMessage,
      currentUrl: input.targetUrl,
      targetUrl: input.targetUrl,
      lastScreenshotBase64: null,
      lastDomSnapshot: null,
      cookiesIsolated: true,
      expiresAt,
      createdAt: ts,
      updatedAt: ts,
      lastError,
    };

    await this.persist(session);
    logger.info('Created isolated cloud browser session', {
      sessionId: session.id,
      workflowId: session.workflowId,
      accountRole: session.accountRole,
      mode: session.mode,
      providerName: session.providerName,
      hasContext: Boolean(session.contextId),
    });
    return session;
  }

  async getSession(sessionId: string): Promise<CloudBrowserSession | null> {
    const session = await this.repo.getBookingSession<CloudBrowserSession>(sessionStorageKey(sessionId));
    if (!session) return null;
    if (
      session.status !== 'CLOSED' &&
      session.status !== 'COMPLETED' &&
      session.status !== 'EXPIRED' &&
      Date.parse(session.expiresAt) < Date.now()
    ) {
      const expired: CloudBrowserSession = {
        ...session,
        status: 'EXPIRED',
        liveViewAvailable: false,
        updatedAt: nowIso(),
      };
      await this.closeLiveHandle(sessionId);
      await this.persist(expired);
      return expired;
    }
    return session;
  }

  async getAuthorizedLiveView(
    sessionId: string,
    ownerId: string
  ): Promise<{ sessionId: string; accountRole: AccountRole; liveViewUrl: string; expiresAt: string }> {
    const session = await this.getSession(sessionId);
    if (!session || session.ownerId !== ownerId) {
      throw new Error('Unauthorized or missing browser session');
    }
    if (await this.safetyLocks.isLocked(session.ownerId, session.ttdAccountId)) {
      throw new Error(`TTD_ACCOUNT_SAFETY_LOCK active for ${session.accountRole}. Live view blocked until manual review.`);
    }
    if (session.status === 'EXPIRED' || session.status === 'CLOSED') {
      throw new Error(`Browser session is ${session.status}`);
    }
    if (!this.provider || !session.providerSessionId) {
      throw new Error('Remote live view is not available for this session');
    }
    const result = await this.provider.getLiveViewUrl(session.providerSessionId);
    return {
      sessionId: session.id,
      accountRole: session.accountRole,
      liveViewUrl: result.liveViewUrl,
      expiresAt: result.expiresAt,
    };
  }

  async reconnectSession(sessionId: string, ownerId: string): Promise<CloudBrowserSession> {
    const session = await this.getSession(sessionId);
    if (!session || session.ownerId !== ownerId) {
      throw new Error('Unauthorized or missing browser session');
    }
    if (await this.safetyLocks.isLocked(session.ownerId, session.ttdAccountId)) {
      throw new Error(`TTD_ACCOUNT_SAFETY_LOCK active for ${session.accountRole}. Reconnection blocked until manual review.`);
    }
    if (session.status === 'EXPIRED' || session.status === 'CLOSED') {
      return session;
    }
    if (!this.provider || !session.providerSessionId) {
      return session;
    }

    try {
      const remoteStatus = await this.provider.getSessionStatus(session.providerSessionId);
      if (remoteStatus.status === 'COMPLETED' || remoteStatus.status === 'TIMED_OUT' || remoteStatus.status === 'ERROR') {
        const expired: CloudBrowserSession = {
          ...session,
          status: 'EXPIRED',
          liveViewAvailable: false,
          lastError: `Remote session ended (${remoteStatus.status})`,
          updatedAt: nowIso(),
        };
        await this.persist(expired);
        return expired;
      }

      if (remoteStatus.wsEndpoint) {
        this.wsEndpoints.set(session.id, remoteStatus.wsEndpoint);
      }
      await this.ensurePlaywrightHandle(session);
      const updated: CloudBrowserSession = {
        ...session,
        status: session.pauseReason ? 'PAUSED_FOR_HUMAN' : 'ACTIVE',
        expiresAt: remoteStatus.expiresAt || session.expiresAt,
        liveViewAvailable: true,
        lastError: null,
        updatedAt: nowIso(),
      };
      await this.persist(updated);
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failed: CloudBrowserSession = {
        ...session,
        mode: 'manual-handoff',
        status: 'MANUAL_HANDOFF',
        liveViewAvailable: false,
        pauseReason: 'USER_ACTION_REQUIRED',
        pauseMessage: `Could not reconnect remote browser (${redactSensitiveUrl(msg)}). Continue in official TTD portal.`,
        lastError: redactSensitiveUrl(msg),
        updatedAt: nowIso(),
      };
      await this.persist(failed);
      return failed;
    }
  }

  private async handleSafetyThreat(
    session: CloudBrowserSession,
    target: string,
    snapshot: BrowserDomSnapshot,
    screenshotBase64: string | null,
    trigger: Parameters<AccountSafetyLockManager['triggerLock']>[0]['trigger'],
    reason: string
  ): Promise<CloudBrowserSession> {
    await this.safetyLocks.triggerLock({
      ownerId: session.ownerId,
      ttdAccountId: session.ttdAccountId,
      accountRole: session.accountRole,
      trigger,
      httpStatus: snapshot.statusCode,
      evidenceUrl: target,
      evidenceExcerpt: snapshot.textExcerpt || reason,
      workflowId: session.workflowId,
    });
    await this.closeLiveHandle(session.id);
    if (this.provider && session.providerSessionId) {
      await this.provider.closeSession(session.providerSessionId).catch(() => undefined);
    }
    const lockedSession: CloudBrowserSession = {
      ...session,
      mode: 'manual-handoff',
      currentUrl: target,
      status: 'MANUAL_HANDOFF',
      liveViewAvailable: false,
      pauseReason: 'USER_ACTION_REQUIRED',
      pauseMessage: `TTD_ACCOUNT_SAFETY_LOCK (${trigger}): ${reason} Automation stopped immediately; manual review required before resuming.`,
      lastDomSnapshot: snapshot,
      lastScreenshotBase64: screenshotBase64,
      updatedAt: nowIso(),
      lastError: `TTD_ACCOUNT_SAFETY_LOCK:${trigger}`,
    };
    await this.persist(lockedSession);
    return lockedSession;
  }

  async navigateAndInspect(sessionId: string, url?: string): Promise<CloudBrowserSession> {
    const session = await this.requireSession(sessionId);
    if (await this.safetyLocks.isLocked(session.ownerId, session.ttdAccountId)) {
      throw new Error(
        `TTD_ACCOUNT_SAFETY_LOCK active for ${session.accountRole}. Automated navigation is blocked until manual review.`
      );
    }
    if (session.status === 'MANUAL_HANDOFF') {
      return session;
    }
    const target = url ?? session.targetUrl;

    try {
      const handle = await this.ensurePlaywrightHandle(session);
      if (handle) {
        const result = await handle.goto(target);
        const snapshot = inspectHtmlForState(target, result.html, result.statusCode);
        const captchaHits = (session.captchaHits ?? 0) + (snapshot.detectedPrompt === 'CAPTCHA_REQUIRED' ? 1 : 0);
        const threat = detectSafetyThreat({
          statusCode: result.statusCode,
          plainText: snapshot.textExcerpt,
          captchaCount: captchaHits,
        });
        if (threat) {
          return this.handleSafetyThreat(
            { ...session, captchaHits },
            target,
            snapshot,
            result.screenshotBase64,
            threat.trigger,
            threat.reason
          );
        }
        const nextStatus: BrowserSessionStatus = snapshot.detectedPrompt ? 'PAUSED_FOR_HUMAN' : 'ACTIVE';
        const updated: CloudBrowserSession = {
          ...session,
          captchaHits,
          currentUrl: target,
          status: nextStatus,
          pauseReason: snapshot.detectedPrompt,
          pauseMessage: snapshot.detectedPrompt
            ? `Human action required (${snapshot.detectedPrompt}) in isolated session for ${session.accountRole}.`
            : null,
          lastScreenshotBase64: result.screenshotBase64,
          lastDomSnapshot: snapshot,
          updatedAt: nowIso(),
          lastError: null,
        };
        await this.persist(updated);
        return updated;
      }

      if (!this.allowHttpInspector) {
        const handoff: CloudBrowserSession = {
          ...session,
          mode: 'manual-handoff',
          currentUrl: target,
          status: 'MANUAL_HANDOFF',
          pauseReason: 'USER_ACTION_REQUIRED',
          pauseMessage: `Manual handoff: open ${target} directly in your Android or desktop browser.`,
          updatedAt: nowIso(),
        };
        await this.persist(handoff);
        return handoff;
      }

      // HTTP DOM inspection fallback (only when allowHttpInspector=true in local tests)
      const response = await fetch(target, {
        headers: {
          'User-Agent': 'TTD-Seva-Companion/1.0 (Personal-Assistant; +https://ttd-seva-companion.cloud.run)',
          Accept: 'text/html,application/xhtml+xml,application/json',
        },
        redirect: 'follow',
      });

      const body = await response.text();
      const snapshot = inspectHtmlForState(target, body, response.status);
      const captchaHits = (session.captchaHits ?? 0) + (snapshot.detectedPrompt === 'CAPTCHA_REQUIRED' ? 1 : 0);
      const threat = detectSafetyThreat({
        statusCode: response.status,
        plainText: snapshot.textExcerpt,
        captchaCount: captchaHits,
      });
      if (threat) {
        return this.handleSafetyThreat(
          { ...session, captchaHits },
          target,
          snapshot,
          null,
          threat.trigger,
          threat.reason
        );
      }

      const nextStatus: BrowserSessionStatus = snapshot.detectedPrompt ? 'PAUSED_FOR_HUMAN' : 'ACTIVE';
      const updated: CloudBrowserSession = {
        ...session,
        captchaHits,
        currentUrl: target,
        status: nextStatus,
        pauseReason: snapshot.detectedPrompt,
        pauseMessage: snapshot.detectedPrompt
          ? `Portal requires ${snapshot.detectedPrompt} for ${session.accountRole}.`
          : null,
        lastDomSnapshot: snapshot,
        updatedAt: nowIso(),
        lastError: null,
      };
      await this.persist(updated);
      return updated;
    } catch (error) {
      const message = redactSensitiveUrl(error instanceof Error ? error.message : 'Navigation failed');
      const failed: CloudBrowserSession = {
        ...session,
        mode: 'manual-handoff',
        status: 'MANUAL_HANDOFF',
        pauseReason: 'USER_ACTION_REQUIRED',
        pauseMessage: `Automated inspection unavailable (${message}). Continue directly in the official TTD portal.`,
        lastError: message,
        updatedAt: nowIso(),
      };
      await this.persist(failed);
      return failed;
    }
  }

  async pauseForHuman(
    sessionId: string,
    reason: HumanPauseReason,
    message: string
  ): Promise<CloudBrowserSession> {
    const session = await this.requireSession(sessionId);
    const updated: CloudBrowserSession = {
      ...session,
      status: 'PAUSED_FOR_HUMAN',
      pauseReason: reason,
      pauseMessage: message,
      updatedAt: nowIso(),
    };
    await this.persist(updated);
    return updated;
  }

  async resumeAfterHuman(
    sessionId: string,
    options?: { verificationUrl?: string; notes?: string }
  ): Promise<CloudBrowserSession> {
    const session = await this.requireSession(sessionId);
    if (await this.safetyLocks.isLocked(session.ownerId, session.ttdAccountId)) {
      throw new Error(
        `TTD_ACCOUNT_SAFETY_LOCK active for ${session.accountRole}. Resume is blocked until manual review.`
      );
    }
    const updated: CloudBrowserSession = {
      ...session,
      status: 'ACTIVE',
      pauseReason: null,
      pauseMessage: options?.notes ?? null,
      currentUrl: options?.verificationUrl ?? session.currentUrl,
      expiresAt: futureIso(SESSION_TTL_MS),
      updatedAt: nowIso(),
    };
    await this.persist(updated);
    if (options?.verificationUrl) {
      return this.navigateAndInspect(sessionId, options.verificationUrl);
    }
    return updated;
  }

  async handoffToPayment(sessionId: string, paymentUrl: string): Promise<CloudBrowserSession> {
    const session = await this.requireSession(sessionId);
    const updated: CloudBrowserSession = {
      ...session,
      status: 'PAYMENT_HANDOFF',
      currentUrl: paymentUrl,
      pauseReason: 'USER_ACTION_REQUIRED',
      pauseMessage: 'Automation stopped for user-controlled payment. Complete payment directly on the official gateway.',
      updatedAt: nowIso(),
    };
    await this.persist(updated);
    return updated;
  }

  async closeSession(sessionId: string, completed = false): Promise<CloudBrowserSession | null> {
    const session = await this.getSession(sessionId);
    if (!session) return null;
    await this.closeLiveHandle(sessionId);
    if (this.provider && session.providerSessionId) {
      await this.provider.closeSession(session.providerSessionId);
    }
    this.wsEndpoints.delete(sessionId);
    const updated: CloudBrowserSession = {
      ...session,
      status: completed ? 'COMPLETED' : 'CLOSED',
      liveViewAvailable: false,
      pauseReason: null,
      updatedAt: nowIso(),
    };
    await this.persist(updated);
    return updated;
  }

  private async ensurePlaywrightHandle(session: CloudBrowserSession): Promise<LivePlaywrightHandle | null> {
    const existing = this.liveHandles.get(session.id);
    if (existing) return existing;

    let wsEndpoint = this.wsEndpoints.get(session.id);
    if (!wsEndpoint && this.provider && session.providerSessionId) {
      const status = await this.provider.getSessionStatus(session.providerSessionId);
      if (status.wsEndpoint) {
        wsEndpoint = status.wsEndpoint;
        this.wsEndpoints.set(session.id, wsEndpoint);
      }
    }

    if (!wsEndpoint && process.env.ENABLE_LOCAL_PLAYWRIGHT !== 'true') {
      return null;
    }

    try {
      if (wsEndpoint && this.cdpConnector) {
        const handle = await this.cdpConnector(wsEndpoint);
        this.liveHandles.set(session.id, handle);
        return handle;
      }

      const pw = await import('playwright');
      const browser = wsEndpoint
        ? await pw.chromium.connectOverCDP(wsEndpoint)
        : await pw.chromium.launch({ headless: true });

      const context = browser.contexts()[0] ?? (await browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent: 'TTD-Seva-Companion/1.0',
      }));
      const page = context.pages()[0] ?? (await context.newPage());

      const handle: LivePlaywrightHandle = {
        goto: async (targetUrl: string) => {
          const resp = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
          const html = await page.content();
          const title = await page.title();
          const buf = await page.screenshot({ type: 'png', fullPage: false });
          return {
            statusCode: resp ? resp.status() : null,
            title,
            html,
            screenshotBase64: buf.toString('base64'),
          };
        },
        close: async () => {
          await browser.close().catch(() => undefined);
        },
      };

      this.liveHandles.set(session.id, handle);
      return handle;
    } catch (error) {
      logger.warn('Playwright CDP connection failed; using fallback', {
        sessionId: session.id,
        error: redactSensitiveUrl(error instanceof Error ? error.message : String(error)),
      });
      return null;
    }
  }

  private async closeLiveHandle(sessionId: string): Promise<void> {
    const handle = this.liveHandles.get(sessionId);
    if (handle) {
      await handle.close().catch(() => undefined);
      this.liveHandles.delete(sessionId);
    }
  }

  private async requireSession(sessionId: string): Promise<CloudBrowserSession> {
    const session = await this.getSession(sessionId);
    if (!session) {
      throw new Error(`Browser session not found: ${sessionId}`);
    }
    if (session.status === 'EXPIRED') {
      throw new Error(`Browser session expired: ${sessionId}`);
    }
    return session;
  }

  private async persist(session: CloudBrowserSession): Promise<void> {
    await this.repo.saveBookingSession(
      sessionStorageKey(session.id),
      session.ownerId,
      session.workflowId,
      session.status,
      session,
      session.updatedAt
    );
  }
}
