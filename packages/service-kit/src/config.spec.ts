import { afterEach, describe, expect, it, vi } from 'vitest';
import { developmentFlag, secretEnv } from './config.js';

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
});
