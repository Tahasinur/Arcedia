import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { config } from '../config.js';
import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter & Ops regressions (SEC-09, REL-03, REL-05, REL-08)', () => {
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

  it('exempts authenticated /api/_svc/* calls from public IP rate limits and trims CORS_ORIGINS (REL-08)', async () => {
    const prev = process.env.CORS_ORIGINS;
    process.env.CORS_ORIGINS = ' https://a.example , https://b.example ';
    try {
      expect(config().corsOrigins).toEqual(['https://a.example', 'https://b.example']);
    } finally {
      if (prev === undefined) delete process.env.CORS_ORIGINS;
      else process.env.CORS_ORIGINS = prev;
    }

    const limiter = new RateLimiter({
      ...config(),
      redisUrl: 'disabled',
      internalKey: 'secret-svc-key',
      rateLimits: { auth: 1, write: 1, read: 1 },
    });
    const mw = limiter.middleware();
    const next = vi.fn();
    const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
    for (let i = 0; i < 5; i++) {
      await mw(
        {
          path: '/api/_svc/catalog/internal/products/export',
          method: 'GET',
          headers: { 'x-internal-key': 'secret-svc-key', 'x-client-ip': '10.0.0.1' },
        } as never,
        res as never,
        next,
      );
    }
    expect(next).toHaveBeenCalledTimes(5);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('Grafana arcedia-overview.json has valid integer gridPos.w across all panels (REL-05)', () => {
    const raw = readFileSync(
      join(
        process.cwd(),
        '..',
        '..',
        'deploy',
        'observability',
        'grafana',
        'dashboards',
        'arcedia-overview.json',
      ),
      'utf8',
    );
    const dashboard = JSON.parse(raw) as { panels: { title: string; gridPos: { w: unknown } }[] };
    for (const panel of dashboard.panels) {
      expect(typeof panel.gridPos.w, panel.title).toBe('number');
    }
  });
});
