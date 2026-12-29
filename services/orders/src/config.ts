import { numberEnv, redisUrlEnv, secretEnv, serviceEnv } from '@arcedia/service-kit';

const S = 'orders';

export const config = () => ({
  port: numberEnv(S, 'PORT', 4003, { min: 0, max: 65535, integer: true }),
  databaseUrl: serviceEnv(S, 'DATABASE_URL', 'postgres://arcedia:arcedia@localhost:5433/orders'),
  redisUrl: redisUrlEnv(S),
  internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
  jwksUrl: serviceEnv(S, 'JWKS_URL', 'http://localhost:4001/.well-known/jwks.json'),
  catalogUrl: serviceEnv(S, 'CATALOG_URL', 'http://localhost:4002'),
  /** Marketplace commission on each seller's subtotal. */
  commissionRate: numberEnv(S, 'COMMISSION_RATE', 0.08, { min: 0, max: 0.5 }),
  /** Unpaid orders are cancelled (and their stock released) after this many minutes. */
  paymentWindowMinutes: numberEnv(S, 'PAYMENT_WINDOW_MINUTES', 30, { min: 1, integer: true }),
  seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
  consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
});

export type OrdersConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('ORDERS_CONFIG');
