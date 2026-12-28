import { logger } from '../utils/logger.js';

export interface RemoteContextResult {
  contextId: string;
}

export interface RemoteSessionHandle {
  providerName: string;
  providerSessionId: string;
  contextId: string | null;
  wsEndpoint: string;
  status: 'RUNNING' | 'COMPLETED' | 'ERROR' | 'TIMED_OUT';
  expiresAt: string;
}

export interface RemoteLiveViewResult {
  liveViewUrl: string;
  expiresAt: string;
}

export interface RemoteBrowserProvider {
  readonly name: string;
  createContext(label: string): Promise<RemoteContextResult>;
  createSession(input: { contextId?: string; keepAlive?: boolean }): Promise<RemoteSessionHandle>;
  getSessionStatus(providerSessionId: string): Promise<{ status: RemoteSessionHandle['status']; wsEndpoint?: string; expiresAt?: string }>;
  getLiveViewUrl(providerSessionId: string): Promise<RemoteLiveViewResult>;
  closeSession(providerSessionId: string): Promise<void>;
}

const LIVE_VIEW_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 30 * 60 * 1000;

export function redactSensitiveUrl(raw: string): string {
  return raw.replace(/([?&](?:apiKey|token|key|secret)=)[^&]+/gi, '$1[REDACTED]');
}

/**
 * Browserbase adapter using REST API v1:
 * - Contexts API (`POST /v1/contexts`) for strict per-account cookie isolation
 * - Sessions API (`POST /v1/sessions`) returning `connectUrl` for `chromium.connectOverCDP()`
 * - Debug/Live View API (`GET /v1/sessions/{id}/debug`) returning `debuggerFullscreenUrl`
 */
export class BrowserbaseRemoteBrowserProvider implements RemoteBrowserProvider {
  readonly name = 'browserbase';
  private readonly baseUrl: string;

  constructor(
    private readonly apiKey: string,
    private readonly projectId: string,
    baseUrl: string = 'https://api.browserbase.com/v1'
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const resp = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-BB-API-Key': this.apiKey,
        ...(init.headers || {}),
      },
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`Browserbase API HTTP ${resp.status}: ${body.slice(0, 200)}`);
    }
    return (await resp.json()) as T;
  }

  async createContext(label: string): Promise<RemoteContextResult> {
    const data = await this.request<{ id: string }>('/contexts', {
      method: 'POST',
      body: JSON.stringify({ projectId: this.projectId }),
    });
    logger.info('Created isolated Browserbase context', { label, contextId: data.id });
    return { contextId: data.id };
  }

  async createSession(input: { contextId?: string; keepAlive?: boolean }): Promise<RemoteSessionHandle> {
    const body: Record<string, unknown> = {
      projectId: this.projectId,
      keepAlive: input.keepAlive ?? true,
    };
    if (input.contextId) {
      body.browserSettings = {
        context: {
          id: input.contextId,
          persist: true,
        },
      };
    }

    const data = await this.request<{
      id: string;
      connectUrl: string;
      status?: string;
      expiresAt?: string;
    }>('/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return {
      providerName: this.name,
      providerSessionId: data.id,
      contextId: input.contextId ?? null,
      wsEndpoint: data.connectUrl,
      status: (data.status as RemoteSessionHandle['status']) || 'RUNNING',
      expiresAt: data.expiresAt || new Date(Date.now() + SESSION_TTL_MS).toISOString(),
    };
  }

  async getSessionStatus(providerSessionId: string): Promise<{
    status: RemoteSessionHandle['status'];
    wsEndpoint?: string;
    expiresAt?: string;
  }> {
    const data = await this.request<{
      id: string;
      status: string;
      connectUrl?: string;
      expiresAt?: string;
    }>(`/sessions/${encodeURIComponent(providerSessionId)}`);

    return {
      status: (data.status as RemoteSessionHandle['status']) || 'RUNNING',
      wsEndpoint: data.connectUrl,
      expiresAt: data.expiresAt,
    };
  }

  async getLiveViewUrl(providerSessionId: string): Promise<RemoteLiveViewResult> {
    const data = await this.request<{
      debuggerFullscreenUrl?: string;
      debuggerUrl?: string;
    }>(`/sessions/${encodeURIComponent(providerSessionId)}/debug`);

    const url = data.debuggerFullscreenUrl || data.debuggerUrl;
    if (!url) {
      throw new Error('Browserbase did not return a live view URL for this session');
    }
    return {
      liveViewUrl: url,
      expiresAt: new Date(Date.now() + LIVE_VIEW_TTL_MS).toISOString(),
    };
  }

  async closeSession(providerSessionId: string): Promise<void> {
    await this.request(`/sessions/${encodeURIComponent(providerSessionId)}`, {
      method: 'POST',
      body: JSON.stringify({
        projectId: this.projectId,
        status: 'REQUEST_RELEASE',
      }),
    }).catch((err) => {
      logger.warn('Failed to release Browserbase session', {
        providerSessionId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }
}

/**
 * Generic CDP adapter when a static BROWSER_WS_ENDPOINT is configured without Browserbase API.
 */
export class GenericCdpRemoteBrowserProvider implements RemoteBrowserProvider {
  readonly name = 'generic-cdp';

  constructor(
    private readonly wsEndpoint: string,
    private readonly viewerBaseUrl?: string
  ) {}

  async createContext(label: string): Promise<RemoteContextResult> {
    return { contextId: `ctx_${label}` };
  }

  async createSession(input: { contextId?: string }): Promise<RemoteSessionHandle> {
    const id = `cdp_${Date.now()}`;
    return {
      providerName: this.name,
      providerSessionId: id,
      contextId: input.contextId ?? null,
      wsEndpoint: this.wsEndpoint,
      status: 'RUNNING',
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
    };
  }

  async getSessionStatus(): Promise<{ status: RemoteSessionHandle['status']; wsEndpoint?: string }> {
    return { status: 'RUNNING', wsEndpoint: this.wsEndpoint };
  }

  async getLiveViewUrl(providerSessionId: string): Promise<RemoteLiveViewResult> {
    if (!this.viewerBaseUrl) {
      throw new Error('BROWSER_VIEWER_BASE_URL is not configured for generic CDP live view');
    }
    return {
      liveViewUrl: `${this.viewerBaseUrl.replace(/\/$/, '')}/session/${encodeURIComponent(providerSessionId)}`,
      expiresAt: new Date(Date.now() + LIVE_VIEW_TTL_MS).toISOString(),
    };
  }

  async closeSession(): Promise<void> {
    // Managed by remote CDP endpoint
  }
}

export function createRemoteBrowserProviderFromEnv(): RemoteBrowserProvider | null {
  const bbKey = process.env.BROWSERBASE_API_KEY?.trim();
  const bbProject = process.env.BROWSERBASE_PROJECT_ID?.trim();
  if (bbKey && bbProject) {
    return new BrowserbaseRemoteBrowserProvider(bbKey, bbProject, process.env.BROWSERBASE_BASE_URL);
  }
  const wsEndpoint = process.env.BROWSER_WS_ENDPOINT?.trim();
  if (wsEndpoint) {
    return new GenericCdpRemoteBrowserProvider(wsEndpoint, process.env.BROWSER_VIEWER_BASE_URL);
  }
  return null;
}
