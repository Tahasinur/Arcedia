import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { clientHeadersOf } from '@/lib/bff';
import { GATEWAY_URL, SITE_URL } from '@/lib/gateway';
import { googleRedirectUri } from '@/lib/visitor';

/** Starts Google sign-in with CSRF state and PKCE S256 verifier stored in an httpOnly cookie. */
export async function GET(request: NextRequest) {
  const state = randomBytes(16).toString('hex');
  const verifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(verifier).digest('base64url');
  const locale = request.nextUrl.searchParams.get('locale') === 'es' ? 'es' : 'en';
  const redirectUri = googleRedirectUri(request.headers);
  let res: Response;
  try {
    res = await fetch(
      `${GATEWAY_URL}/api/auth/google/url?${new URLSearchParams({ redirectUri, state, codeChallenge })}`,
      {
        cache: 'no-store',
        headers: clientHeadersOf(request),
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    return NextResponse.redirect(`${SITE_URL}/${locale}/login?error=google_unavailable`);
  }
  if (!res.ok) return NextResponse.redirect(`${SITE_URL}/${locale}/login?error=google_unavailable`);
  let url: string;
  try {
    ({ url } = (await res.json()) as { url: string });
  } catch {
    return NextResponse.redirect(`${SITE_URL}/${locale}/login?error=google_unavailable`);
  }
  if (!url) return NextResponse.redirect(`${SITE_URL}/${locale}/login?error=google_unavailable`);
  const response = NextResponse.redirect(url);
  response.cookies.set('arc_oauth', `${state}.${locale}.${verifier}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/api/auth/google/callback',
  });
  return response;
}
