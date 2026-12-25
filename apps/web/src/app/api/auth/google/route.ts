import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { clientHeadersOf } from '@/lib/bff';
import { GATEWAY_URL, SITE_URL } from '@/lib/gateway';
import { googleRedirectUri } from '@/lib/visitor';

/** Starts Google sign-in; the state cookie protects the callback against CSRF. */
export async function GET(request: NextRequest) {
  const state = randomBytes(16).toString('hex');
  const locale = request.nextUrl.searchParams.get('locale') === 'es' ? 'es' : 'en';
  const redirectUri = googleRedirectUri(request.headers);
  const res = await fetch(
    `${GATEWAY_URL}/api/auth/google/url?${new URLSearchParams({ redirectUri, state })}`,
    { cache: 'no-store', headers: clientHeadersOf(request) },
  );
  if (!res.ok) return NextResponse.redirect(`${SITE_URL}/${locale}/login?error=google_unavailable`);
  const { url } = (await res.json()) as { url: string };
  const response = NextResponse.redirect(url);
  response.cookies.set('arc_oauth', `${state}.${locale}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/',
  });
  return response;
}
