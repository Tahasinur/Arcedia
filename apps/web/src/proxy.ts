import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy } from './lib/csp';
import { refreshTokensDetailed } from './lib/gateway';
import { ACCESS_COOKIE, authCookies, isExpired, REFRESH_COOKIE } from './lib/session';
import { isCrossSite, visitorHeaders } from './lib/visitor';
import { routing } from './i18n/routing';

const intl = createMiddleware(routing);

/**
 * 0. API routes: refuses changes sent by another site's page.
 * 1. Keeps the session alive: an expired access token is renewed with the refresh token
 *    before rendering (a redirect to the same URL carries the new cookies to the page).
 * 2. Locale detection and prefixing (`/es/...`, `/en/...`), and the content security policy.
 */
export default async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith('/api/')) {
    if (isCrossSite(request))
      return NextResponse.json({ message: 'Cross-site request refused' }, { status: 403 });
    return NextResponse.next();
  }
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  if (request.method === 'GET' && refresh && isExpired(access)) {
    const refreshed = await refreshTokensDetailed(refresh, visitorHeaders(request.headers));
    if (refreshed.status === 'ok') {
      const response = NextResponse.redirect(request.nextUrl);
      for (const c of authCookies(refreshed.tokens))
        response.cookies.set(c.name, c.value, c.options);
      return response;
    }
    if (refreshed.status === 'invalid') {
      const response = NextResponse.redirect(request.nextUrl);
      response.cookies.delete(ACCESS_COOKIE);
      response.cookies.delete(REFRESH_COOKIE);
      return response;
    }
    // Upstream gateway unavailable/timed out: preserve refresh cookie and render gracefully.
  }
  const response = intl(request);
  response.headers.set(
    'Content-Security-Policy',
    contentSecurityPolicy(
      process.env.PUBLIC_GATEWAY_URL || 'http://localhost:4000',
      process.env.NODE_ENV === 'development',
    ),
  );
  return response;
}

export const config = {
  matcher: ['/api/:path*', '/((?!api|_next|_vercel|.*\\..*).*)'],
};
