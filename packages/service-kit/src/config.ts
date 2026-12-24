/**
 * Reads `<SERVICE>_<KEY>` first and falls back to `<KEY>`, so several services can run in
 * one process (the demo bundle) with different settings, e.g. ORDERS_DATABASE_URL.
 */
export function serviceEnv(service: string, key: string, fallback?: string): string {
  const prefixed = process.env[`${service.toUpperCase().replace(/-/g, '_')}_${key}`];
  const value = prefixed ?? process.env[key] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing environment variable ${key} for service ${service}`);
  }
  return value;
}

export function optionalServiceEnv(service: string, key: string): string | undefined {
  return process.env[`${service.toUpperCase().replace(/-/g, '_')}_${key}`] ?? process.env[key];
}

export const isProduction = () => process.env.NODE_ENV === 'production';

const REDIS_OFF = new Set(['', 'none', 'off', 'disabled', 'false', 'memory']);

/**
 * Redis is optional. An empty REDIS_URL or `disabled`/`none`/`off` turns it off: the event
 * bus, login throttling and rate limits then keep their state in this process, which is
 * enough for the single-process demo bundle.
 */
export function redisEnabled(url: string | undefined): url is string {
  return url !== undefined && !REDIS_OFF.has(url.trim().toLowerCase());
}
