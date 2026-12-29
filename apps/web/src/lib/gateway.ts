/** Server-to-server calls from the web app (BFF) to the API gateway. */
export const GATEWAY_URL = (process.env.GATEWAY_URL ?? 'http://localhost:4000').replace(/\/$/, '');
/** Render sets RENDER_EXTERNAL_URL to this site's own public address. */
export const SITE_URL = (
  process.env.SITE_URL ??
  process.env.RENDER_EXTERNAL_URL ??
  'http://localhost:3000'
).replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

export async function readError(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => null);
  const raw = body?.message;
  const message = Array.isArray(raw) ? raw.join(', ') : (raw ?? response.statusText);
  return new ApiError(response.status, message, body);
}

export type RefreshedTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export type RefreshResult =
  { status: 'ok'; tokens: RefreshedTokens } | { status: 'invalid' } | { status: 'unavailable' };

/**
 * Renews a session with the gateway without ever throwing on transient timeouts/outages.
 * Distinguishes definitive token rejection (`invalid`, 401/403) from upstream downtime (`unavailable`).
 */
export async function refreshTokensDetailed(
  refreshToken: string,
  headers: Record<string, string> = {},
): Promise<RefreshResult> {
  try {
    const response = await fetch(`${GATEWAY_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401 || response.status === 403) return { status: 'invalid' };
    if (!response.ok) return { status: 'unavailable' };
    const tokens = (await response.json()) as RefreshedTokens;
    return { status: 'ok', tokens };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function refreshTokens(
  refreshToken: string,
  headers: Record<string, string> = {},
): Promise<RefreshedTokens | null> {
  const result = await refreshTokensDetailed(refreshToken, headers);
  return result.status === 'ok' ? result.tokens : null;
}
