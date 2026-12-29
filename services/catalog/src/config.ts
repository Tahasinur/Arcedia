import {
  numberEnv,
  optionalServiceEnv,
  redisUrlEnv,
  secretEnv,
  serviceEnv,
} from '@arcedia/service-kit';

const S = 'catalog';

export const config = () => ({
  port: numberEnv(S, 'PORT', 4002, { min: 0, max: 65535, integer: true }),
  mongoUri: serviceEnv(S, 'MONGODB_URI', 'mongodb://localhost:27017/?directConnection=true'),
  mongoDb: serviceEnv(S, 'MONGODB_DB', 'catalog'),
  redisUrl: redisUrlEnv(S),
  internalKey: secretEnv(S, 'INTERNAL_API_KEY', 'dev-internal-key'),
  jwksUrl: serviceEnv(S, 'JWKS_URL', 'http://localhost:4001/.well-known/jwks.json'),
  cloudinaryUrl: optionalServiceEnv(S, 'CLOUDINARY_URL'),
  /** Fallback when the free FX API is unreachable. */
  usdToBdt: numberEnv(S, 'FX_USD_BDT', 122, { min: 1 }),
  fetchRates: serviceEnv(S, 'FETCH_FX_RATES', 'true') === 'true',
  /** Unpaid checkouts give their stock back after this many minutes. */
  reservationMinutes: numberEnv(S, 'RESERVATION_MINUTES', 30, { min: 1, integer: true }),
  seed: serviceEnv(S, 'SEED_DEMO_DATA', 'true') === 'true',
  consumeEvents: serviceEnv(S, 'CONSUME_EVENTS', 'true') === 'true',
  useAtlasSearch: serviceEnv(S, 'ATLAS_SEARCH', 'true') === 'true',
});

export type CatalogConfig = ReturnType<typeof config>;
export const CONFIG = Symbol('CATALOG_CONFIG');
