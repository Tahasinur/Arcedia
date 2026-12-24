import { optionalServiceEnv, secretEnv, serviceEnv } from '@arcedia/service-kit';

const S = 'trades';

export const config = () => {
  // Minutes instead of days, so a whole trade can be shown in one sitting.
  const demo = serviceEnv(S, 'DEMO_TIMERS', 'false') === 'true';
  const minutes = (name: string, normal: number, short: number) =>
    Number(serviceEnv(S, name, String(demo ? short : normal)));
  const delivery = optionalServiceEnv(S, 'DELIVERY_MINUTES') ?? (demo ? '5' : undefined);
  return {
    port: Number(serviceEnv(S, 'PORT', '4005')),
    databaseUrl: serviceEnv(S, 'DATABASE_URL', 'postgres://arcedia:arcedia@localhost:5433/trades'),
    redisUrl: serviceEnv(S, 'REDIS_URL', 'redis://localhost:6379'),
    internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
    jwksUrl: serviceEnv(S, 'JWKS_URL', 'http://localhost:4001/.well-known/jwks.json'),
    ordersUrl: serviceEnv(S, 'ORDERS_URL', 'http://localhost:4003'),
    /** How long the buyer has to check the work before the creator is paid. */
    assetReviewMinutes: minutes('ASSET_REVIEW_MINUTES', 48 * 60, 2),
    commissionReviewMinutes: minutes('COMMISSION_REVIEW_MINUTES', 72 * 60, 5),
    /** Replaces the delivery time promised in the listing. Null uses the listing. */
    deliveryMinutes: delivery ? Number(delivery) : null,
    /** Creators must answer a problem report within this time, or an admin takes over. */
    sellerResponseMinutes: minutes('SELLER_RESPONSE_MINUTES', 72 * 60, 5),
    sweepSeconds: Number(serviceEnv(S, 'SWEEP_SECONDS', demo ? '5' : '30')),
    seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
    consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
  };
};

export type TradesConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('TRADES_CONFIG');
