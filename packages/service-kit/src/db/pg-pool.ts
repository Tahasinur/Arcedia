import { Logger } from '@nestjs/common';
import pg from 'pg';

const logger = new Logger('Postgres');

// All bigint / bigserial columns in Arcedia use safe integer mode (`mode: 'number'`).
// Parse INT8 (OID 20) as JS numbers consistently across raw pg queries and Drizzle ORM.
pg.types.setTypeParser(pg.types.builtins.INT8, (val) => Number(val));

export function parsePgPoolMax(raw = process.env.PG_POOL_MAX, fallback = 10): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
}

/**
 * A pg pool that survives dropped server connections. Serverless Postgres (Neon) and poolers
 * close connections at will; without listeners, pg emits an unhandled `error` event on the
 * client and takes the whole process down. With them, the affected query fails and the pool
 * opens a new connection.
 */
export function createPgPool(connectionString: string, service: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    // The demo bundle runs several pools against one small server: it lowers this.
    max: parsePgPoolMax(),
    idleTimeoutMillis: 30_000,
    keepAlive: true,
  });
  pool.on('error', (error) => logger.warn(`${service}: idle connection lost (${error.message})`));
  pool.on('connect', (client) =>
    client.on('error', (error) => logger.warn(`${service}: connection lost (${error.message})`)),
  );
  return pool;
}
