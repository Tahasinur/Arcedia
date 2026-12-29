import {
  developmentFlag,
  numberEnv,
  optionalServiceEnv,
  redisUrlEnv,
  secretEnv,
  serviceEnv,
} from '@arcedia/service-kit';

const S = 'payments';

export const config = () => ({
  port: numberEnv(S, 'PORT', 4004, { min: 0, max: 65535, integer: true }),
  databaseUrl: serviceEnv(S, 'DATABASE_URL', 'postgres://arcedia:arcedia@localhost:5433/payments'),
  redisUrl: redisUrlEnv(S),
  internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
  jwksUrl: serviceEnv(S, 'JWKS_URL', 'http://localhost:4001/.well-known/jwks.json'),
  ordersUrl: serviceEnv(S, 'ORDERS_URL', 'http://localhost:4003'),
  /** Without Stripe keys: a pretend processor that takes no money. Explicit in production. */
  simulated: developmentFlag(S, 'SIMULATED_PAYMENTS'),
  /** Test-mode keys only. */
  stripeSecretKey: optionalServiceEnv(S, 'STRIPE_SECRET_KEY'),
  stripePublishableKey: optionalServiceEnv(S, 'STRIPE_PUBLISHABLE_KEY'),
  stripeWebhookSecret: optionalServiceEnv(S, 'STRIPE_WEBHOOK_SECRET'),
  /** Bangladesh BDT payment gateway (SSLCommerz covering bKash, Nagad, Rocket & local cards). */
  sslcommerzStoreId: optionalServiceEnv(S, 'SSLCOMMERZ_STORE_ID'),
  sslcommerzStorePasswd: optionalServiceEnv(S, 'SSLCOMMERZ_STORE_PASSWD'),
  sslcommerzSandbox: developmentFlag(S, 'SSLCOMMERZ_SANDBOX'),
  siteUrl: serviceEnv(S, 'SITE_URL', 'http://localhost:3000'),
  publicGatewayUrl: serviceEnv(S, 'PUBLIC_GATEWAY_URL', 'http://localhost:4000'),
  seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
  consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
});

export type PaymentsConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('PAYMENTS_CONFIG');
