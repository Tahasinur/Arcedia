import { decodeJwt } from 'jose';
import type { AccessTokenClaims } from '@arcedia/contracts';

export const ACCESS_COOKIE = 'arc_at';
export const REFRESH_COOKIE = 'arc_rt';
export const MFA_COOKIE = 'arc_mfa';
export const CURRENCY_COOKIE = 'arc_currency';
export const CART_COOKIE = 'arc_cart';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

function decodeRaw(token: string | undefined): (AccessTokenClaims & { exp?: number }) | null {
  if (!token) return null;
  try {
    return decodeJwt(token) as AccessTokenClaims & { exp?: number };
  } catch {
    return null;
  }
}

/**
 * Reads the claims for rendering decisions only (menus, redirects). Every service verifies
 * the signature itself, so a tampered cookie gets nothing but 401s. Expired tokens return null.
 */
export function claimsOf(token: string | undefined): (AccessTokenClaims & { exp?: number }) | null {
  const payload = decodeRaw(token);
  if (!payload?.exp || payload.exp * 1000 <= Date.now()) return null;
  return payload;
}

export function isExpired(token: string | undefined, skewSeconds = 30): boolean {
  const exp = decodeRaw(token)?.exp;
  return !exp || exp * 1000 < Date.now() + skewSeconds * 1000;
}

export function mfaCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/api/auth/login-2fa',
    maxAge: 300,
  };
}

const secure = process.env.NODE_ENV === 'production';

export function authCookies(tokens: TokenPair) {
  return [
    {
      name: ACCESS_COOKIE,
      value: tokens.accessToken,
      options: {
        httpOnly: true,
        secure,
        sameSite: 'lax' as const,
        path: '/',
        maxAge: tokens.expiresIn,
      },
    },
    {
      name: REFRESH_COOKIE,
      value: tokens.refreshToken,
      options: {
        httpOnly: true,
        secure,
        sameSite: 'lax' as const,
        path: '/',
        maxAge: 30 * 24 * 3600,
      },
    },
  ];
}
