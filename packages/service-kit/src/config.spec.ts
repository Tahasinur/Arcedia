import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  developmentFlag,
  numberEnv,
  redisEnabled,
  redisUrlEnv,
  secretEnv,
  serviceEnv,
} from './config.js';
import { parsePgPoolMax } from './db/pg-pool.js';
import { captureException, setErrorReporter } from './error-tracking.js';

describe('settings that must be safe in production', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('uses the well-known secret in development only', () => {
    vi.stubEnv('TEST_KEY', '');
    expect(secretEnv('demo', 'TEST_KEY', 'known')).toBe('known');
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => secretEnv('demo', 'TEST_KEY', 'known')).toThrow(/TEST_KEY/);
    vi.stubEnv('TEST_KEY', 'known');
    expect(() => secretEnv('demo', 'TEST_KEY', 'known')).toThrow(/TEST_KEY/);
    vi.stubEnv('TEST_KEY', 'private');
    expect(secretEnv('demo', 'TEST_KEY', 'known')).toBe('private');
  });

  it('turns development helpers off in production unless asked', () => {
    vi.stubEnv('TEST_FLAG', undefined);
    expect(developmentFlag('demo', 'TEST_FLAG')).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    expect(developmentFlag('demo', 'TEST_FLAG')).toBe(false);
    vi.stubEnv('TEST_FLAG', 'true');
    expect(developmentFlag('demo', 'TEST_FLAG')).toBe(true);
  });

  it('falls back safely on empty/invalid numeric env vars and PG_POOL_MAX (CODE-05)', () => {
    vi.stubEnv('ORDERS_PORT', '   ');
    vi.stubEnv('PORT', '');
    expect(serviceEnv('orders', 'PORT', '4003')).toBe('4003');
    vi.stubEnv('COMMISSION_RATE', 'abc');
    expect(numberEnv('orders', 'COMMISSION_RATE', 0.08, { min: 0, max: 0.5 })).toBe(0.08);
    vi.stubEnv('COMMISSION_RATE', '0.99');
    expect(numberEnv('orders', 'COMMISSION_RATE', 0.08, { min: 0, max: 0.5 })).toBe(0.08);
    vi.stubEnv('COMMISSION_RATE', '0.12');
    expect(numberEnv('orders', 'COMMISSION_RATE', 0.08, { min: 0, max: 0.5 })).toBe(0.12);
    expect(parsePgPoolMax('')).toBe(10);
    expect(parsePgPoolMax('   ')).toBe(10);
    expect(parsePgPoolMax('abc')).toBe(10);
    expect(parsePgPoolMax('0')).toBe(10);
    expect(parsePgPoolMax('25')).toBe(25);
    vi.stubEnv('REDIS_URL', '');
    expect(redisUrlEnv('orders')).toBe('');
    expect(redisEnabled(redisUrlEnv('orders'))).toBe(false);
  });

  it('forwards captured server errors to registered error-tracking hooks (CODE-05)', () => {
    const reported: Array<{ err: unknown; service: string }> = [];
    setErrorReporter((err, ctx) => reported.push({ err, service: ctx.service }));
    try {
      const boom = new Error('boom');
      captureException(boom, { service: 'orders', method: 'POST', path: '/checkout' });
      expect(reported).toEqual([{ err: boom, service: 'orders' }]);
    } finally {
      setErrorReporter(null);
    }
  });
});
