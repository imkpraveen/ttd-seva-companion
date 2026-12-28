import crypto from 'node:crypto';
import type { DataRepository } from '../db/repository.js';
import { logger } from '../utils/logger.js';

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
  mode: 'playwright-cdp' | 'playwright-local' | 'http-dom-inspector' | 'manual-handoff';
  status: BrowserSessionStatus;
  pauseReason: HumanPauseReason | null;
  pauseMessage: string | null;
  currentUrl: string;
  targetUrl: string;
  lastScreenshotBase64: string | null;
  lastDomSnapshot: BrowserDomSnapshot | null;
  remoteStreamUrl: string | null;
  cookiesIsolated: boolean;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
}

interface LivePlaywrightHandle {
  close: () => Promise<void>;
  goto: (url: string) => Promise<{ statusCode: number | null; title: string; html: string; screenshotBase64: string | null }>;
  fillAndClick?: (fields: Record<string, string>, submitSelector?: string) => Promise<{ url: string; title: string; html: string; screenshotBase64: string | null }>;
}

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
  private readonly wsEndpoint: string | undefined;

  constructor(private readonly repo: DataRepository, options?: { wsEndpoint?: string }) {
    this.wsEndpoint = options?.wsEndpoint ?? process.env.BROWSER_WS_ENDPOINT;
  }

  async createSession(input: {
    ownerId: string;
    workflowId: string;
    ttdAccountId: string;
    accountRole: AccountRole;
    targetUrl: string;
  }): Promise<CloudBrowserSession> {
    const id = crypto.randomUUID();
    const ts = nowIso();
    let mode: CloudBrowserSession['mode'] = 'http-dom-inspector';
    let remoteStreamUrl: string | null = null;

    if (this.wsEndpoint) {
      mode = 'playwright-cdp';
      remoteStreamUrl = process.env.BROWSER_VIEWER_BASE_URL
        ? `${process.env.BROWSER_VIEWER_BASE_URL.replace(/\/$/, '')}/session/${id}`
        : null;
    }

    const session: CloudBrowserSession = {
      id,
      ownerId: input.ownerId,
      workflowId: input.workflowId,
      ttdAccountId: input.ttdAccountId,
      accountRole: input.accountRole,
      mode,
      status: 'CREATED',
      pauseReason: null,
      pauseMessage: null,
      currentUrl: input.targetUrl,
      targetUrl: input.targetUrl,
      lastScreenshotBase64: null,
      lastDomSnapshot: null,
      remoteStreamUrl,
      cookiesIsolated: true,
      expiresAt: futureIso(SESSION_TTL_MS),
      createdAt: ts,
      updatedAt: ts,
      lastError: null,
    };

    await this.persist(session);
    logger.info('Created isolated cloud browser session', {
      sessionId: session.id,
      workflowId: session.workflowId,
      accountRole: session.accountRole,
      mode: session.mode,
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
        updatedAt: nowIso(),
      };
      await this.closeLiveHandle(sessionId);
      await this.persist(expired);
      return expired;
    }
    return session;
  }

  async navigateAndInspect(sessionId: string, url?: string): Promise<CloudBrowserSession> {
    const session = await this.requireSession(sessionId);
    const target = url ?? session.targetUrl;

    try {
      const handle = await this.ensurePlaywrightHandle(session);
      if (handle) {
        const result = await handle.goto(target);
        const snapshot = inspectHtmlForState(target, result.html, result.statusCode);
        const nextStatus: BrowserSessionStatus = snapshot.detectedPrompt ? 'PAUSED_FOR_HUMAN' : 'ACTIVE';
        const updated: CloudBrowserSession = {
          ...session,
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

      // Cloud Run / HTTP DOM inspection fallback (no stealth, respects HTTP status codes & blocks)
      const response = await fetch(target, {
        headers: {
          'User-Agent': 'TTD-Seva-Companion/1.0 (Personal-Assistant; +https://ttd-seva-companion.cloud.run)',
          Accept: 'text/html,application/xhtml+xml,application/json',
        },
        redirect: 'follow',
      });

      const body = await response.text();
      if (response.status === 403 || response.status === 429) {
        const handoff: CloudBrowserSession = {
          ...session,
          mode: 'manual-handoff',
          currentUrl: target,
          status: 'MANUAL_HANDOFF',
          pauseReason: 'USER_ACTION_REQUIRED',
          pauseMessage: `Portal returned HTTP ${response.status}. Switching to user-controlled manual handoff.`,
          lastDomSnapshot: inspectHtmlForState(target, body, response.status),
          updatedAt: nowIso(),
          lastError: `HTTP ${response.status}`,
        };
        await this.persist(handoff);
        return handoff;
      }

      const snapshot = inspectHtmlForState(target, body, response.status);
      const nextStatus: BrowserSessionStatus = snapshot.detectedPrompt ? 'PAUSED_FOR_HUMAN' : 'ACTIVE';
      const updated: CloudBrowserSession = {
        ...session,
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
      const message = error instanceof Error ? error.message : 'Navigation failed';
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
    const updated: CloudBrowserSession = {
      ...session,
      status: completed ? 'COMPLETED' : 'CLOSED',
      pauseReason: null,
      updatedAt: nowIso(),
    };
    await this.persist(updated);
    return updated;
  }

  private async ensurePlaywrightHandle(session: CloudBrowserSession): Promise<LivePlaywrightHandle | null> {
    const existing = this.liveHandles.get(session.id);
    if (existing) return existing;

    if (!this.wsEndpoint && process.env.ENABLE_LOCAL_PLAYWRIGHT !== 'true') {
      return null;
    }

    try {
      const pw = await import('playwright');
      const browser = this.wsEndpoint
        ? await pw.chromium.connectOverCDP(this.wsEndpoint)
        : await pw.chromium.launch({ headless: true });

      // Strictly isolated browser context per TTD account session (never shared cookies/storage)
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent: 'TTD-Seva-Companion/1.0',
      });
      const page = await context.newPage();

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
          await context.close().catch(() => undefined);
          await browser.close().catch(() => undefined);
        },
      };

      this.liveHandles.set(session.id, handle);
      return handle;
    } catch (error) {
      logger.warn('Playwright unavailable, falling back to HTTP/DOM inspector', {
        sessionId: session.id,
        error: error instanceof Error ? error.message : String(error),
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
