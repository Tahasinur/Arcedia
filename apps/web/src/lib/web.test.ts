import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { call } from './client';
import { contentSecurityPolicy } from './csp';
import { discountPercent, money } from './format';
import { refreshTokensDetailed } from './gateway';
import { disconnectRealtime, sharedSocket } from './realtime';
import { safeNext } from './redirect';
import { authCookies, claimsOf, isExpired } from './session';

const key = new TextEncoder().encode('test-secret-for-decoding-only-000');
const jwt = (expSeconds: number) =>
  new SignJWT({ roles: ['buyer'], name: 'Ana' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('u1')
    .setExpirationTime(Math.floor(Date.now() / 1000) + expSeconds)
    .sign(key);

describe('session helpers', () => {
  it('reads claims and detects expiry with a safety margin', async () => {
    const fresh = await jwt(600);
    expect(claimsOf(fresh)).toMatchObject({ sub: 'u1', name: 'Ana', roles: ['buyer'] });
    expect(isExpired(fresh)).toBe(false);
    expect(isExpired(await jwt(10))).toBe(true);
    expect(isExpired(undefined)).toBe(true);
    expect(claimsOf('garbage')).toBeNull();
  });

  it('keeps tokens in httpOnly cookies', () => {
    const cookies = authCookies({ accessToken: 'a', refreshToken: 'r', expiresIn: 900 });
    expect(cookies.every((c) => c.options.httpOnly && c.options.sameSite === 'lax')).toBe(true);
    expect(cookies[0].options.maxAge).toBe(900);
  });
});

describe('safeNext', () => {
  it.each([
    [null, '/'],
    ['/es/seller', '/seller'],
    ['/en', '/'],
    ['/account?tab=security', '/account?tab=security'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
  ])('%s → %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe('formatting', () => {
  it('formats both currencies', () => {
    expect(money(122_000, 'BDT', 'en')).toBe('৳1,220');
    expect(money(122_000, 'BDT', 'es')).toContain('1,220');
    expect(money(1999, 'USD', 'en')).toBe('$19.99');
  });

  it('computes discounts only when there is a previous price', () => {
    expect(discountPercent(8000, 10000)).toBe(20);
    expect(discountPercent(8000, null)).toBe(0);
    expect(discountPercent(10000, 8000)).toBe(0);
  });
});

describe('Sprint 1 regressions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('refreshTokensDetailed distinguishes invalid (401) from upstream outages without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network down')));
    expect(await refreshTokensDetailed('rt')).toEqual({ status: 'unavailable' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    expect(await refreshTokensDetailed('rt')).toEqual({ status: 'invalid' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    expect(await refreshTokensDetailed('rt')).toEqual({ status: 'unavailable' });
  });

  it('store page passes required { name } interpolation and en.json / es.json share identical keys & ICU variables', () => {
    const src = readFileSync(
      join(process.cwd(), 'src', 'app', '[locale]', 's', '[slug]', 'page.tsx'),
      'utf8',
    );
    expect(src).toMatch(/t\('products',\s*\{\s*name:\s*store\.name\s*\}\)/);

    const flatten = (obj: Record<string, unknown>, prefix = ''): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (typeof v === 'string') out[key] = v;
        else if (v && typeof v === 'object')
          Object.assign(out, flatten(v as Record<string, unknown>, key));
      }
      return out;
    };
    const vars = (text: string) => {
      const names = new Set<string>();
      let depth = 0;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '{') {
          if (depth === 0) {
            const match = text.slice(i + 1).match(/^\s*([a-zA-Z0-9_]+)\s*(?:,|\})/);
            if (match) names.add(match[1]);
          }
          depth += 1;
        } else if (ch === '}' && depth > 0) {
          depth -= 1;
        }
      }
      return [...names].sort();
    };

    const en = flatten(
      JSON.parse(readFileSync(join(process.cwd(), 'messages', 'en.json'), 'utf8')),
    );
    const es = flatten(
      JSON.parse(readFileSync(join(process.cwd(), 'messages', 'es.json'), 'utf8')),
    );
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(en)) {
      expect(vars(es[k]), `ICU placeholder mismatch on key ${k}`).toEqual(vars(v));
    }
  });

  it('call() sends POST for falsy non-undefined bodies and does not redirect on silent GET 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await call('/api/bff/example', { body: false });
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');

    const assign = vi.fn();
    vi.stubGlobal('window', {
      location: { pathname: '/en/p/foo', search: '', assign },
    });
    await expect(call('/api/bff/wishlist/ids')).rejects.toThrow('Unauthorized');
    expect(assign).not.toHaveBeenCalled();
  });

  it('disconnectRealtime() cancels an in-flight socket connection attempt', async () => {
    let resolveFetch!: (res: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );
    const pending = sharedSocket();
    disconnectRealtime();
    resolveFetch(
      new Response(
        JSON.stringify({
          token: 'tok',
          url: 'http://localhost:4000',
          path: '/api/realtime/socket.io',
        }),
        { status: 200 },
      ),
    );
    expect(await pending).toBeNull();
  });

  it('claimsOf rejects expired tokens (SEC-10) and CSP safely handles invalid gateway URLs (REL-07)', async () => {
    expect(claimsOf(await jwt(-5))).toBeNull();
    expect(isExpired(await jwt(-5), 0)).toBe(true);
    expect(() => contentSecurityPolicy('not a url')).not.toThrow();
    expect(contentSecurityPolicy('https://api.arcedia.example')).toContain(
      'wss://api.arcedia.example',
    );
  });

  it('enforces Sprint 4 UX contracts: metadata on all pages, error.tsx, mobile 16px fields & brand accent', async () => {
    const { existsSync, readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { dateTime, DEFAULT_TIME_ZONE } = await import('./format');

    const localeDir = join(process.cwd(), 'src', 'app', '[locale]');
    expect(existsSync(join(localeDir, 'error.tsx'))).toBe(true);

    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : entry.name === 'page.tsx' ? [full] : [];
      });
    const pages = walk(localeDir);
    const missingMeta = pages.filter((file) => {
      const rel = file.slice(localeDir.length + 1).replaceAll('\\', '/');
      if (rel === 'page.tsx' || rel === '[...rest]/page.tsx') return false;
      return !/export\s+async\s+function\s+generateMetadata\b/.test(readFileSync(file, 'utf8'));
    });
    expect(missingMeta).toEqual([]);

    const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');
    expect(css).toMatch(/@utility field[\s\S]*text-base\b/);

    for (const rel of [
      'src/components/commerce/PayClient.tsx',
      'src/components/account/PaymentMethods.tsx',
      'src/components/payments/PaymentOverlay.tsx',
    ]) {
      expect(readFileSync(join(process.cwd(), rel), 'utf8')).not.toContain('#f97316');
    }

    expect(DEFAULT_TIME_ZONE).not.toBe('Asia/Dhaka');
    expect(dateTime('2026-01-15T12:00:00Z', 'en', 'UTC')).toContain('12:00');
  });
});
