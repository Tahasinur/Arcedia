import { randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { clientHeadersOf } from '@/lib/bff';
import { GATEWAY_URL, refreshTokensDetailed, type RefreshedTokens } from '@/lib/gateway';
import { ACCESS_COOKIE, authCookies, CART_COOKIE, isExpired, REFRESH_COOKIE } from '@/lib/session';

/**
 * Backend-for-frontend: client components call `/api/bff/<path>` and this handler forwards
 * to the gateway with the access token from the httpOnly cookie, refreshing it if needed.
 */
async function handle(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const target = `${GATEWAY_URL}/api/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`;
  let access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  const authState: {
    renewed: RefreshedTokens | null;
    clearSession: boolean;
    refreshAttempted: boolean;
  } = {
    renewed: null,
    clearSession: false,
    refreshAttempted: false,
  };

  const tryRefresh = async (tokenToUse: string) => {
    authState.refreshAttempted = true;
    const res = await refreshTokensDetailed(tokenToUse, clientHeadersOf(request));
    if (res.status === 'ok') {
      authState.renewed = res.tokens;
      access = res.tokens.accessToken;
      authState.clearSession = false;
      return true;
    }
    if (res.status === 'invalid') {
      access = undefined;
      authState.clearSession = true;
    }
    return false;
  };

  const applySessionCookies = (response: NextResponse) => {
    if (authState.renewed) {
      for (const c of authCookies(authState.renewed)) {
        response.cookies.set(c.name, c.value, c.options);
      }
    } else if (authState.clearSession) {
      response.cookies.delete(ACCESS_COOKIE);
      response.cookies.delete(REFRESH_COOKIE);
    }
    return response;
  };

  if (refresh && isExpired(access)) {
    await tryRefresh(refresh);
  }

  // Guests get an anonymous cart id; orders merges it into the account cart at sign-in.
  let cartId = request.cookies.get(CART_COOKIE)?.value;
  const newCart = !cartId;
  cartId ??= randomUUID();

  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
  const idempotencyKey = request.headers.get('idempotency-key');
  const timeoutMs = path[0] === 'ai' ? 65_000 : 20_000;
  const forward = (token?: string) =>
    fetch(target, {
      method: request.method,
      headers: {
        'Content-Type': request.headers.get('content-type') ?? 'application/json',
        ...clientHeadersOf(request),
        'x-cart-id': cartId,
        ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body,
      cache: 'no-store',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
    });

  let upstream: Response;
  try {
    upstream = await forward(access);
    // If access token was rejected before local expiry check caught it, refresh once and retry.
    if (upstream.status === 401 && refresh && !authState.refreshAttempted) {
      if (await tryRefresh(refresh)) {
        upstream = await forward(access);
      }
    }
  } catch {
    return applySessionCookies(
      NextResponse.json({ message: 'Upstream service unavailable' }, { status: 502 }),
    );
  }

  // Opening a store or confirming email returns a fresh session: keep tokens out of the browser.
  const routeKey = path.join('/');
  if (
    upstream.ok &&
    request.method === 'POST' &&
    (routeKey === 'stores' || routeKey === 'auth/verify-email/confirm')
  ) {
    let session: Parameters<typeof authCookies>[0] & { user: unknown };
    try {
      session = (await upstream.json()) as Parameters<typeof authCookies>[0] & {
        user: unknown;
      };
    } catch {
      return applySessionCookies(
        NextResponse.json({ message: 'Invalid response from upstream service' }, { status: 502 }),
      );
    }
    const response = NextResponse.json({ user: session.user }, { status: upstream.status });
    for (const c of authCookies(session)) response.cookies.set(c.name, c.value, c.options);
    return response;
  }

  // Name or photo changed: renew the access token so the header shows them right away.
  if (upstream.ok && request.method === 'PATCH' && path.join('/') === 'users/me' && refresh) {
    // The refresh token rotates: use the new one if this request already renewed it.
    const nextRefresh = authState.renewed?.refreshToken ?? refresh;
    const postUpdate = await refreshTokensDetailed(nextRefresh, clientHeadersOf(request));
    if (postUpdate.status === 'ok') authState.renewed = postUpdate.tokens;
  }

  const headers: Record<string, string> = {
    'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
  };
  const disposition = upstream.headers.get('content-disposition');
  if (disposition) headers['Content-Disposition'] = disposition;
  const noSniff = upstream.headers.get('x-content-type-options');
  if (noSniff) headers['X-Content-Type-Options'] = noSniff;
  const cacheControl = upstream.headers.get('cache-control');
  if (cacheControl) headers['Cache-Control'] = cacheControl;
  const response = new NextResponse(upstream.status === 204 ? null : upstream.body, {
    status: upstream.status,
    headers,
  });
  applySessionCookies(response);
  if (newCart) {
    response.cookies.set(CART_COOKIE, cartId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 24 * 3600,
    });
  }
  return response;
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
