import {
  numberEnv,
  optionalServiceEnv,
  redisUrlEnv,
  secretEnv,
  serviceEnv,
} from '@arcedia/service-kit';

const S = 'trades';

export const config = () => {
  // Minutes instead of days, so a whole trade can be shown in one sitting.
  const demo = serviceEnv(S, 'DEMO_TIMERS', 'false') === 'true';
  const minutes = (name: string, normal: number, short: number) =>
    numberEnv(S, name, demo ? short : normal, { min: 1, integer: true });
  const deliveryRaw = optionalServiceEnv(S, 'DELIVERY_MINUTES');
  const deliveryParsed = deliveryRaw !== undefined ? Number(deliveryRaw) : demo ? 5 : null;
  const deliveryMinutes =
    deliveryParsed !== null && Number.isFinite(deliveryParsed) && deliveryParsed >= 1
      ? Math.floor(deliveryParsed)
      : null;
  return {
    port: numberEnv(S, 'PORT', 4005, { min: 0, max: 65535, integer: true }),
    databaseUrl: serviceEnv(S, 'DATABASE_URL', 'postgres://arcedia:arcedia@localhost:5433/trades'),
    redisUrl: redisUrlEnv(S),
    internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
    jwksUrl: serviceEnv(S, 'JWKS_URL', 'http://localhost:4001/.well-known/jwks.json'),
    ordersUrl: serviceEnv(S, 'ORDERS_URL', 'http://localhost:4003'),
    /** How long the buyer has to check the work before the creator is paid. */
    assetReviewMinutes: minutes('ASSET_REVIEW_MINUTES', 48 * 60, 2),
    commissionReviewMinutes: minutes('COMMISSION_REVIEW_MINUTES', 72 * 60, 5),
    /** Replaces the delivery time promised in the listing. Null uses the listing. */
    deliveryMinutes,
    /** Creators must answer a problem report within this time, or an admin takes over. */
    sellerResponseMinutes: minutes('SELLER_RESPONSE_MINUTES', 72 * 60, 5),
    sweepSeconds: numberEnv(S, 'SWEEP_SECONDS', demo ? 5 : 30, { min: 1, integer: true }),
    seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
    consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
  };
};

export type TradesConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('TRADES_CONFIG');
