import { NextResponse, type NextRequest } from 'next/server';
import { CURRENCY_COOKIE } from '@/lib/session';

export async function POST(request: NextRequest) {
  let body: { currency?: string };
  try {
    body = (await request.json()) as { currency?: string };
  } catch {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(CURRENCY_COOKIE, body.currency === 'BDT' ? 'BDT' : 'USD', {
    path: '/',
    maxAge: 365 * 24 * 3600,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return response;
}
