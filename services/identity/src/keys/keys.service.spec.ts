import { decodeJwt } from 'jose';
import { afterEach, describe, expect, it } from 'vitest';
import type { IdentityConfig } from '../config.js';
import { KeysService } from './keys.service.js';

const baseConfig = (jwtPrivateKey?: string) =>
  ({ jwtPrivateKey, accessTtlSeconds: 300 }) as IdentityConfig;

describe('KeysService', () => {
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('fails fast in constructor when NODE_ENV=production and JWT_PRIVATE_KEY is missing or blank', () => {
    process.env.NODE_ENV = 'production';
    expect(() => new KeysService(baseConfig(undefined))).toThrow(/JWT_PRIVATE_KEY/);
    expect(() => new KeysService(baseConfig('   '))).toThrow(/JWT_PRIVATE_KEY/);
  });

  it('generates an ephemeral RS256 key in development and mints MFA tokens with unique jti', async () => {
    process.env.NODE_ENV = 'development';
    const keys = new KeysService(baseConfig(undefined));
    const t1 = await keys.signMfaToken('user-1');
    const t2 = await keys.signMfaToken('user-1');
    const p1 = decodeJwt(t1);
    const p2 = decodeJwt(t2);
    expect(p1.jti).toBeTruthy();
    expect(p2.jti).toBeTruthy();
    expect(p1.jti).not.toBe(p2.jti);
  });
});
