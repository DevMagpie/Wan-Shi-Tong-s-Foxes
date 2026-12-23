import type {
  RelayBrowserApp,
  RelayConnectionConfig,
  RelayFlagCreatedResponse,
  RelayFlagRequest,
  RelayFlagWaitResult,
  RelayInterventionFlag,
  RelayScrapeRequest,
  RelayScrapeResult,
} from '../types/archiver';
import { normalizeBaseUrl } from '../utils/url';

export class RelayApiError extends Error {
  status: number;
  payload?: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'RelayApiError';
    this.status = status;
    this.payload = payload;
  }
}

function buildAuthHeaders(config: RelayConnectionConfig, apiKey: string): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    if (config.authHeaderMode === 'x-app-key') {
      headers['X-App-Key'] = apiKey.trim();
    } else {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }
  }
  return headers;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * GET /api/health
 */
export async function checkRelayHealth(baseUrl: string): Promise<{ ok: boolean; service: string }> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/health`, { method: 'GET' });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new RelayApiError(
      typeof data.error === 'string' ? data.error : `Health check failed (${res.status})`,
      res.status,
      data
    );
  }
  return {
    ok: Boolean(data.ok),
    service: typeof data.service === 'string' ? data.service : 'RelayBrowser',
  };
}

/**
 * POST /api/v1/pair (Local RelayBrowser Desktop origin-approval handshake)
 */
export async function pairWithRelayDesktop(
  baseUrl: string,
  payload: { name: string; description?: string; initialUrl?: string }
): Promise<{ appId: string; apiKey: string; baseUrl: string; app: RelayBrowserApp }> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/v1/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new RelayApiError(
      typeof data.error === 'string'
        ? data.error
        : res.status === 403
          ? 'Pairing request was denied or timed out in RelayBrowser Desktop.'
          : `Pairing failed (${res.status})`,
      res.status,
      data
    );
  }
  return data as unknown as {
    appId: string;
    apiKey: string;
    baseUrl: string;
    app: RelayBrowserApp;
  };
}

/**
 * GET /api/v1/apps/{appId}/state
 */
export async function getRelayAppState(
  config: RelayConnectionConfig,
  apiKey: string
): Promise<RelayBrowserApp> {
  const base = normalizeBaseUrl(config.baseUrl);
  if (!config.appId.trim()) {
    throw new RelayApiError('App ID is required.', 400);
  }
  const res = await fetch(`${base}/api/v1/apps/${encodeURIComponent(config.appId.trim())}/state`, {
    method: 'GET',
    headers: buildAuthHeaders(config, apiKey),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new RelayApiError(
      typeof data.error === 'string' ? data.error : `State check failed (${res.status})`,
      res.status,
      data
    );
  }
  return data.app as RelayBrowserApp;
}

/**
 * POST /api/v1/apps/{appId}/scrape
 * Returns structured result on BOTH HTTP 200 (success) and HTTP 422 (flagged/needs human intervention).
 */
export async function scrapeWithRelay(
  config: RelayConnectionConfig,
  apiKey: string,
  request: RelayScrapeRequest
): Promise<{ status: number; result: RelayScrapeResult }> {
  const base = normalizeBaseUrl(config.baseUrl);
  if (!config.appId.trim()) {
    throw new RelayApiError('Pair with RelayBrowser Desktop or enter an App ID first.', 400);
  }
  const res = await fetch(`${base}/api/v1/apps/${encodeURIComponent(config.appId.trim())}/scrape`, {
    method: 'POST',
    headers: buildAuthHeaders(config, apiKey),
    body: JSON.stringify({
      autoFlagOnMissing: true,
      timeoutMs: Math.min(30000, Math.max(500, request.timeoutMs ?? config.timeoutMs ?? 8000)),
      ...request,
    }),
  });
  const data = await parseJsonSafe(res);
  if (res.status === 200 || res.status === 422) {
    return {
      status: res.status,
      result: data as unknown as RelayScrapeResult,
    };
  }
  throw new RelayApiError(
    typeof data.error === 'string' ? data.error : `Scrape request failed (${res.status})`,
    res.status,
    data
  );
}

/**
 * POST /api/v1/apps/{appId}/flag
 */
export async function flagRelaySession(
  config: RelayConnectionConfig,
  apiKey: string,
  request: RelayFlagRequest
): Promise<RelayFlagCreatedResponse> {
  const base = normalizeBaseUrl(config.baseUrl);
  if (!config.appId.trim()) {
    throw new RelayApiError('App ID is required to flag a session.', 400);
  }
  const res = await fetch(`${base}/api/v1/apps/${encodeURIComponent(config.appId.trim())}/flag`, {
    method: 'POST',
    headers: buildAuthHeaders(config, apiKey),
    body: JSON.stringify(request),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new RelayApiError(
      typeof data.error === 'string' ? data.error : `Flag creation failed (${res.status})`,
      res.status,
      data
    );
  }
  return data as unknown as RelayFlagCreatedResponse;
}

/**
 * GET /api/v1/apps/{appId}/flags/{flagId}
 */
export async function getRelayFlagStatus(
  config: RelayConnectionConfig,
  apiKey: string,
  flagId: string
): Promise<RelayInterventionFlag> {
  const base = normalizeBaseUrl(config.baseUrl);
  const res = await fetch(
    `${base}/api/v1/apps/${encodeURIComponent(config.appId.trim())}/flags/${encodeURIComponent(flagId)}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(config, apiKey),
    }
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new RelayApiError(
      typeof data.error === 'string' ? data.error : `Failed to fetch flag status (${res.status})`,
      res.status,
      data
    );
  }
  return data.flag as RelayInterventionFlag;
}

/**
 * GET /api/v1/apps/{appId}/flags/{flagId}/wait?timeoutMs=...
 */
export async function waitForRelayFlag(
  config: RelayConnectionConfig,
  apiKey: string,
  flagId: string,
  timeoutMs = 60000,
  signal?: AbortSignal
): Promise<RelayFlagWaitResult> {
  const base = normalizeBaseUrl(config.baseUrl);
  const clamped = Math.min(180000, Math.max(1000, Math.round(timeoutMs)));
  const res = await fetch(
    `${base}/api/v1/apps/${encodeURIComponent(config.appId.trim())}/flags/${encodeURIComponent(flagId)}/wait?timeoutMs=${clamped}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(config, apiKey),
      signal,
    }
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new RelayApiError(
      typeof data.error === 'string' ? data.error : `Flag wait failed (${res.status})`,
      res.status,
      data
    );
  }
  return data as unknown as RelayFlagWaitResult;
}
