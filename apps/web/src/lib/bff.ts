import { NextResponse, type NextRequest } from 'next/server';
import { GATEWAY_URL, readError } from './gateway';
import { authCookies, MFA_COOKIE, mfaCookieOptions, type TokenPair } from './session';
import { visitorHeaders } from './visitor';

export function clientHeadersOf(request: NextRequest): Record<string, string> {
  return visitorHeaders(request.headers);
}

export async function postGateway(request: NextRequest, path: string, body: unknown) {
  return fetch(`${GATEWAY_URL}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...clientHeadersOf(request) },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
}

/** Parses JSON body (400 on malformed JSON) and forwards to an auth endpoint (502 on outage). */
export async function forwardAuth(request: NextRequest, path: string) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }
  let upstream: Response;
  try {
    upstream = await postGateway(request, path, payload);
  } catch {
    return NextResponse.json({ message: 'Authentication service unavailable' }, { status: 502 });
  }
  return sessionResponse(upstream);
}

/** Turns an identity response into cookies; only the profile goes back to the browser. */
export async function sessionResponse(upstream: Response) {
  if (!upstream.ok) {
    const error = await readError(upstream);
    return NextResponse.json({ message: error.message }, { status: upstream.status });
  }
  let body: TokenPair & {
    user?: unknown;
    mfaRequired?: boolean;
    mfaToken?: string;
  };
  try {
    body = (await upstream.json()) as TokenPair & {
      user?: unknown;
      mfaRequired?: boolean;
      mfaToken?: string;
    };
  } catch {
    return NextResponse.json(
      { message: 'Invalid response from authentication service' },
      { status: 502 },
    );
  }
  if (body.mfaRequired && body.mfaToken) {
    const response = NextResponse.json({ mfaRequired: true });
    response.cookies.set(MFA_COOKIE, body.mfaToken, mfaCookieOptions());
    return response;
  }
  const response = NextResponse.json({ user: body.user });
  for (const c of authCookies(body)) response.cookies.set(c.name, c.value, c.options);
  return response;
}
