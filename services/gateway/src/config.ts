import {
  developmentFlag,
  isProduction,
  numberEnv,
  optionalServiceEnv,
  redisUrlEnv,
  secretEnv,
  serviceEnv,
} from '@arcedia/service-kit';

const S = 'gateway';

export const SERVICES = [
  'identity',
  'catalog',
  'orders',
  'payments',
  'trades',
  'engagement',
  'ai',
] as const;
export type ServiceName = (typeof SERVICES)[number];

const DEFAULT_PORTS: Record<ServiceName, number> = {
  identity: 4001,
  catalog: 4002,
  orders: 4003,
  payments: 4004,
  trades: 4005,
  engagement: 4006,
  ai: 8000,
};

export const config = () => ({
  port: numberEnv(S, 'PORT', 4000, { min: 0, max: 65535, integer: true }),
  redisUrl: redisUrlEnv(S),
  /** Unlocks `/api/_svc/*` for services hosted in other containers (e.g. the AI service). */
  internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
  /** Proves that a request comes from our website, whose `x-client-ip` can then be believed. */
  webKey: optionalServiceEnv(S, 'WEB_PROXY_KEY') || (isProduction() ? undefined : 'dev-web-key'),
  /** API documentation pages. */
  docs: developmentFlag(S, 'API_DOCS'),
  corsOrigins: serviceEnv(S, 'CORS_ORIGINS', 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  breakerThreshold: numberEnv(S, 'BREAKER_THRESHOLD', 5, { min: 1, integer: true }),
  breakerCooldownMs: numberEnv(S, 'BREAKER_COOLDOWN_MS', 10_000, { min: 100, integer: true }),
  rateLimits: {
    auth: numberEnv(S, 'RATE_LIMIT_AUTH', 20, { min: 1, integer: true }),
    write: numberEnv(S, 'RATE_LIMIT_WRITE', 120, { min: 1, integer: true }),
    read: numberEnv(S, 'RATE_LIMIT_READ', 600, { min: 1, integer: true }),
  },
  urls: Object.fromEntries(
    SERVICES.map((name) => [
      name,
      serviceEnv(S, `${name.toUpperCase()}_URL`, `http://localhost:${DEFAULT_PORTS[name]}`).replace(
        /\/$/,
        '',
      ),
    ]),
  ) as Record<ServiceName, string>,
});

export type GatewayConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('GATEWAY_CONFIG');
