import { NextResponse, type NextRequest } from 'next/server';
import { postGateway, sessionResponse } from '@/lib/bff';
import { MFA_COOKIE, mfaCookieOptions } from '@/lib/session';

export async function POST(request: NextRequest) {
  let payload: { mfaToken?: string; code?: string };
  try {
    payload = (await request.json()) as { mfaToken?: string; code?: string };
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }
  const mfaToken = payload.mfaToken || request.cookies.get(MFA_COOKIE)?.value;
  if (!mfaToken) {
    return NextResponse.json({ message: 'Verification expired, sign in again' }, { status: 401 });
  }
  let upstream: Response;
  try {
    upstream = await postGateway(request, '/auth/login/2fa', { mfaToken, code: payload.code });
  } catch {
    return NextResponse.json({ message: 'Authentication service unavailable' }, { status: 502 });
  }
  const response = await sessionResponse(upstream);
  if (upstream.ok) {
    response.cookies.set(MFA_COOKIE, '', { ...mfaCookieOptions(), maxAge: 0 });
  }
  return response;
}
