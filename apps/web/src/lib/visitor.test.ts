import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy } from './csp';
import { googleRedirectUri, isCrossSite, visitorHeaders } from './visitor';

describe('visitorHeaders', () => {
  afterEach(() => vi.unstubAllEnvs());
  const from = (h: Record<string, string>) => visitorHeaders(new Headers(h))['x-client-ip'];

  it('takes the address the host saw, not the one the visitor claims', () => {
    expect(from({ 'x-forwarded-for': '6.6.6.6, 203.0.113.5' })).toBe('203.0.113.5');
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    const sent = { 'x-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '203.0.113.9' };
    expect(from(sent)).toBe('203.0.113.9');
    expect(from({})).toBe('');
  });

  it('believes the Cloudflare relay about the visitor only when it has the key', () => {
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    const sent = { 'cf-connecting-ip': '192.0.2.1', 'x-client-ip': '203.0.113.7' };
    expect(from({ ...sent, 'x-web-key': '' })).toBe('192.0.2.1');
    vi.stubEnv('WEB_PROXY_KEY', 'secret');
    expect(from(sent)).toBe('192.0.2.1');
    expect(from({ ...sent, 'x-web-key': 'guess' })).toBe('192.0.2.1');
    expect(from({ ...sent, 'x-web-key': 'secret' })).toBe('203.0.113.7');
  });

  it('proves itself to the gateway only when a key is set', () => {
    expect(visitorHeaders(new Headers())).not.toHaveProperty('x-web-key');
    vi.stubEnv('WEB_PROXY_KEY', 'secret');
    expect(visitorHeaders(new Headers())['x-web-key']).toBe('secret');
  });
});

describe('googleRedirectUri', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('returns to the Cloudflare address only when the relay proves it is the relay', () => {
    const own = 'http://localhost:3000/api/auth/google/callback';
    const sent = { 'x-relay-origin': 'https://pages.test' };
    const uri = (h: Record<string, string>) => googleRedirectUri(new Headers(h));
    expect(uri({ ...sent, 'x-web-key': '' })).toBe(own);
    vi.stubEnv('WEB_PROXY_KEY', 'secret');
    expect(uri({})).toBe(own);
    expect(uri({ ...sent, 'x-web-key': 'guess' })).toBe(own);
    expect(uri({ ...sent, 'x-web-key': 'secret' })).toBe(
      'https://pages.test/api/auth/google/callback',
    );
  });
});

describe('isCrossSite', () => {
  const sent = (headers: Record<string, string>, method = 'POST') =>
    isCrossSite({ method, headers: new Headers({ host: 'arcedia.test', ...headers }) });

  it.each([
    [{ 'sec-fetch-site': 'same-origin' }, false],
    [{ 'sec-fetch-site': 'cross-site' }, true],
    [{ 'sec-fetch-site': 'same-site' }, true],
    [{ origin: 'https://arcedia.test' }, false],
    [{ origin: 'https://evil.test' }, true],
    [{ origin: 'null' }, true],
    [{}, false],
  ])('%j → %s', (headers, expected) => {
    expect(sent(headers as Record<string, string>)).toBe(expected);
  });

  it('leaves reading alone', () => {
    expect(sent({ 'sec-fetch-site': 'cross-site' }, 'GET')).toBe(false);
  });
});

describe('contentSecurityPolicy', () => {
  it('lets pages talk to the API, live updates included, and nobody frame them', () => {
    const policy = contentSecurityPolicy('https://api.arcedia.test/');
    expect(policy).toContain("connect-src 'self' https://api.arcedia.test wss://api.arcedia.test");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain('unsafe-eval');
  });
});
