/**
 * Reads `<SERVICE>_<KEY>` first and falls back to `<KEY>`, so several services can run in
 * one process (the demo bundle) with different settings, e.g. ORDERS_DATABASE_URL.
 * Empty/whitespace strings are treated as unset when a fallback is provided.
 */
export function serviceEnv(service: string, key: string, fallback?: string): string {
  const prefixed = process.env[`${service.toUpperCase().replace(/-/g, '_')}_${key}`];
  const raw =
    prefixed !== undefined && prefixed.trim() !== ''
      ? prefixed
      : process.env[key] !== undefined && process.env[key]!.trim() !== ''
        ? process.env[key]
        : fallback;
  if (raw === undefined) {
    throw new Error(`Missing environment variable ${key} for service ${service}`);
  }
  return raw;
}

export function optionalServiceEnv(service: string, key: string): string | undefined {
  const prefixed = process.env[`${service.toUpperCase().replace(/-/g, '_')}_${key}`];
  if (prefixed !== undefined && prefixed.trim() !== '') return prefixed;
  const globalVal = process.env[key];
  return globalVal !== undefined && globalVal.trim() !== '' ? globalVal : undefined;
}

/** Parses a finite bounded numeric env var, falling back safely on empty or non-numeric input. */
export function numberEnv(
  service: string,
  key: string,
  fallback: number,
  bounds: { min?: number; max?: number; integer?: boolean } = {},
): number {
  const raw = optionalServiceEnv(service, key);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const value = bounds.integer ? Math.floor(parsed) : parsed;
  if (bounds.min !== undefined && value < bounds.min) return fallback;
  if (bounds.max !== undefined && value > bounds.max) return fallback;
  return value;
}

export const isProduction = () => process.env.NODE_ENV === 'production';

/**
 * A secret with a well-known value for development. In production that value, or none at all,
 * stops the service from starting: anyone can read the fallback in the source code.
 */
export function secretEnv(service: string, key: string, developmentValue: string): string {
  const value = optionalServiceEnv(service, key);
  if (!isProduction()) return value || developmentValue;
  if (!value || value === developmentValue)
    throw new Error(`Set ${key} to a private random value before running ${service} in production`);
  return value;
}

/** An on/off setting that is on in development and must be turned on explicitly in production. */
export const developmentFlag = (service: string, key: string) =>
  serviceEnv(service, key, isProduction() ? 'false' : 'true') === 'true';

/**
 * Reads `<SERVICE>_REDIS_URL` or `REDIS_URL`, preserving an explicit empty string `""`
 * (which disables Redis per `redisEnabled()`).
 */
export function redisUrlEnv(service: string, fallback = 'redis://localhost:6379'): string {
  const prefixed = process.env[`${service.toUpperCase().replace(/-/g, '_')}_REDIS_URL`];
  if (prefixed !== undefined) return prefixed;
  if (process.env.REDIS_URL !== undefined) return process.env.REDIS_URL;
  return fallback;
}

const REDIS_OFF = new Set(['', 'none', 'off', 'disabled', 'false', 'memory']);

/**
 * Redis is optional. An empty REDIS_URL or `disabled`/`none`/`off` turns it off: the event
 * bus, login throttling and rate limits then keep their state in this process, which is
 * enough for the single-process demo bundle.
 */
export function redisEnabled(url: string | undefined): url is string {
  return url !== undefined && !REDIS_OFF.has(url.trim().toLowerCase());
}
