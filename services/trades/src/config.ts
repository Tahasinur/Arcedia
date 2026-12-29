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
    catalogUrl: optionalServiceEnv(S, 'CATALOG_URL'),
    /** How long the buyer has to check the work before the creator is paid. */
    assetReviewMinutes: minutes('ASSET_REVIEW_MINUTES', 48 * 60, 2),
    commissionReviewMinutes: minutes('COMMISSION_REVIEW_MINUTES', 72 * 60, 5),
    /** How long a creator has to accept/decline a pending_acceptance commission brief. */
    acceptWindowMinutes: minutes('ACCEPT_WINDOW_MINUTES', 48 * 60, 5),
    /** Replaces the delivery time promised in the listing. Null uses the listing. */
    deliveryMinutes,
    /** Creators must answer a problem report within this time, or an admin takes over. */
    sellerResponseMinutes: minutes('SELLER_RESPONSE_MINUTES', 72 * 60, 5),
    sweepSeconds: numberEnv(S, 'SWEEP_SECONDS', demo ? 5 : 30, { min: 1, integer: true }),
    /** Private file storage (S3/R2 when configured, otherwise private local vault outside public/). */
    fileStorageDir: serviceEnv(S, 'FILE_STORAGE_DIR', '.arcedia-files'),
    maxFileSizeBytes: numberEnv(S, 'MAX_FILE_SIZE_BYTES', 50 * 1024 * 1024, {
      min: 1024,
      integer: true,
    }),
    s3Endpoint: optionalServiceEnv(S, 'S3_ENDPOINT'),
    s3Bucket: optionalServiceEnv(S, 'S3_BUCKET'),
    s3Region: serviceEnv(S, 'S3_REGION', 'auto'),
    s3AccessKeyId: optionalServiceEnv(S, 'S3_ACCESS_KEY_ID'),
    s3SecretAccessKey: optionalServiceEnv(S, 'S3_SECRET_ACCESS_KEY'),
    /** Optional ClamAV daemon for streaming INSTREAM antivirus scanning. */
    clamavHost: optionalServiceEnv(S, 'CLAMAV_HOST'),
    clamavPort: numberEnv(S, 'CLAMAV_PORT', 3310, { min: 1, max: 65535, integer: true }),
    seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
    consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
  };
};

export type TradesConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('TRADES_CONFIG');
