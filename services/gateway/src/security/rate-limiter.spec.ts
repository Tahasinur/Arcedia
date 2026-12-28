import { describe, expect, it, vi } from 'vitest';
import { config } from '../config.js';
import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter Sprint 2 regressions (SEC-09, REL-03)', () => {
  it('routes refresh, 2fa, and password-change paths into the strict auth bucket', () => {
    const limiter = new RateLimiter({
      ...config(),
      redisUrl: 'disabled',
      rateLimits: { auth: 20, write: 120, read: 600 },
    });
    for (const path of [
      '/api/auth/login',
      '/api/auth/refresh',
      '/api/auth/2fa/enable',
      '/api/auth/2fa/disable',
      '/api/users/me/password',
    ]) {
      expect(limiter.bucket(path, 'POST'), path).toEqual({ name: 'auth', limit: 20 });
    }
    expect(limiter.bucket('/api/products', 'GET')).toEqual({ name: 'read', limit: 600 });
    expect(limiter.bucket('/api/cart/items', 'POST')).toEqual({ name: 'write', limit: 120 });
  });

  it('uses an atomic Lua eval script when backed by Redis', async () => {
    const limiter = new RateLimiter({ ...config(), redisUrl: 'disabled' });
    const evalMock = vi.fn().mockResolvedValue(1);
    (limiter as unknown as { redis: unknown }).redis = { status: 'ready', eval: evalMock };
    await expect(limiter.allowUpgrade('198.51.100.1')).resolves.toBe(true);
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(String(evalMock.mock.calls[0][0])).toContain("redis.call('INCR'");
    expect(String(evalMock.mock.calls[0][0])).toContain("redis.call('EXPIRE'");
  });
});
