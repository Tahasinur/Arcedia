import {
  developmentFlag,
  numberEnv,
  optionalServiceEnv,
  redisUrlEnv,
  secretEnv,
  serviceEnv,
} from '@arcedia/service-kit';

const S = 'identity';

/** All settings in one place; `IDENTITY_<KEY>` overrides `<KEY>` (see service-kit). */
export const config = () => ({
  port: numberEnv(S, 'PORT', 4001, { min: 0, max: 65535, integer: true }),
  databaseUrl: serviceEnv(S, 'DATABASE_URL', 'postgres://arcedia:arcedia@localhost:5433/identity'),
  redisUrl: redisUrlEnv(S),
  internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
  /** PEM (or base64 of it). Generated and kept in memory in development if missing. */
  jwtPrivateKey: optionalServiceEnv(S, 'JWT_PRIVATE_KEY'),
  /** 32-byte key (hex or base64) that encrypts TOTP secrets at rest. */
  encryptionKey: secretEnv(S, 'ENCRYPTION_KEY', 'dev-only-encryption-key-change-me'),
  /** Short, because a suspension or a removed role only takes effect when it runs out. */
  accessTtlSeconds: numberEnv(S, 'ACCESS_TOKEN_TTL', 300, { min: 30, integer: true }),
  refreshTtlDays: numberEnv(S, 'REFRESH_TOKEN_TTL_DAYS', 30, { min: 1, integer: true }),
  googleClientId: optionalServiceEnv(S, 'GOOGLE_CLIENT_ID'),
  googleClientSecret: optionalServiceEnv(S, 'GOOGLE_CLIENT_SECRET'),
  /** Explicit allowlist of OAuth callback URIs (comma-separated). Also allows SITE_URL & CORS_ORIGINS callbacks. */
  googleRedirectUris: (optionalServiceEnv(S, 'GOOGLE_REDIRECT_URIS') ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean),
  corsOrigins: (optionalServiceEnv(S, 'CORS_ORIGINS') ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean),
  siteUrl: optionalServiceEnv(S, 'SITE_URL')?.replace(/\/$/, ''),
  /** cloudinary://key:secret@cloud: signs the browser's direct avatar uploads. */
  cloudinaryUrl: optionalServiceEnv(S, 'CLOUDINARY_URL'),
  /** One-click sign-in as a demo buyer or seller, and their published password. */
  demoLogin: developmentFlag(S, 'DEMO_LOGIN'),
  /** The same for the demo admin. Never turn this on where strangers can reach the site. */
  demoAdmin: developmentFlag(S, 'DEMO_ADMIN'),
  /** Private password of the seeded admin; applied on every start. */
  adminPassword: optionalServiceEnv(S, 'ADMIN_PASSWORD') || undefined,
  seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
  consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
});

export type IdentityConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('IDENTITY_CONFIG');
