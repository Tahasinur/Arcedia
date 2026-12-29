import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { postGateway } from '@/lib/bff';
import { SITE_URL } from '@/lib/gateway';
import { authCookies, MFA_COOKIE, mfaCookieOptions } from '@/lib/session';
import { googleRedirectUri } from '@/lib/visitor';

function safeMatch(a: string, b: string) {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function GET(request: NextRequest) {
  const [expectedState = '', rawLocale = 'en', codeVerifier = ''] = (
    request.cookies.get('arc_oauth')?.value ?? ''
  ).split('.');
  const locale = rawLocale === 'es' ? 'es' : 'en';
  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state');

  const clearOauth = (response: NextResponse) => {
    response.cookies.set('arc_oauth', '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 0,
      path: '/api/auth/google/callback',
    });
    return response;
  };
  const fail = (reason: string) =>
    clearOauth(NextResponse.redirect(`${SITE_URL}/${locale}/login?error=${reason}`));

  if (!code || !state || !codeVerifier || !safeMatch(state, expectedState)) {
    return fail('google_state');
  }

  let upstream: Response;
  try {
    upstream = await postGateway(request, '/auth/google', {
      code,
      redirectUri: googleRedirectUri(request.headers),
      codeVerifier,
    });
  } catch {
    return fail('google_failed');
  }
  if (!upstream.ok) return fail('google_failed');
  let body: Parameters<typeof authCookies>[0] & { mfaRequired?: boolean; mfaToken?: string };
  try {
    body = await upstream.json();
  } catch {
    return fail('google_failed');
  }
  if (body.mfaRequired && body.mfaToken) {
    const response = clearOauth(NextResponse.redirect(`${SITE_URL}/${locale}/login?mfa=1`));
    response.cookies.set(MFA_COOKIE, body.mfaToken, mfaCookieOptions());
    return response;
  }
  const response = clearOauth(NextResponse.redirect(`${SITE_URL}/${locale}`));
  for (const c of authCookies(body)) response.cookies.set(c.name, c.value, c.options);
  return response;
}
