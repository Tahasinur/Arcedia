import { Logger } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import type { EventEnvelope } from '@arcedia/contracts';
import type { EventBus } from './event-bus.js';

/** DDL each PostgreSQL service includes in its migrations. */
export const OUTBOX_DDL = `
CREATE TABLE IF NOT EXISTS outbox (
  id bigserial PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS outbox_unpublished ON outbox (id) WHERE published_at IS NULL;
`;

interface Queryable {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

/** Stage an event inside the caller's transaction; it is published only after commit. */
export async function stageEvent(client: Queryable, event: EventEnvelope) {
  await client.query('INSERT INTO outbox (event_id, payload) VALUES ($1, $2)', [
    event.id,
    JSON.stringify(event),
  ]);
}

/** Relays committed outbox rows to the event bus in insertion order. */
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private stopped = false;
  private inFlight?: Promise<void>;
  private lastPrunedAt = 0;

  constructor(
    private readonly pool: Pool,
    private readonly bus: EventBus,
    private readonly intervalMs = 500,
  ) {}

  /**
   * Claims and commits one row per short transaction (`FOR UPDATE SKIP LOCKED`) so a failure
   * mid-batch never rolls back `published_at` for events that were already published.
   */
  async publishPending(batch = 100): Promise<number> {
    let published = 0;
    for (let i = 0; i < batch; i++) {
      if (this.stopped) break;
      const client: PoolClient = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query<{ id: string; payload: EventEnvelope }>(
          `SELECT id, payload FROM outbox WHERE published_at IS NULL
           ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        );
        if (rows.length === 0) {
          await client.query('COMMIT');
          break;
        }
        const row = rows[0];
        await this.bus.publishEnvelope(row.payload);
        await client.query('UPDATE outbox SET published_at = now() WHERE id = $1', [row.id]);
        await client.query('COMMIT');
        published += 1;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }
    return published;
  }

  /** Removes published outbox rows older than 7 days to keep the table bounded. */
  async prunePublished(retentionDays = 7) {
    await this.pool.query(
      `DELETE FROM outbox WHERE published_at IS NOT NULL AND published_at < now() - $1 * interval '1 day'`,
      [retentionDays],
    );
  }

  start() {
    this.stopped = false;
    this.timer = setInterval(() => {
      if (this.busy || this.stopped) return;
      this.busy = true;
      this.inFlight = this.publishPending()
        .then(async () => {
          if (Date.now() - this.lastPrunedAt > 3_600_000) {
            this.lastPrunedAt = Date.now();
            await this.prunePublished().catch(() => undefined);
          }
        })
        .catch((error) => {
          this.logger.error(`outbox relay failed: ${String(error)}`);
        })
        .finally(() => {
          this.busy = false;
          this.inFlight = undefined;
        });
    }, this.intervalMs);
    this.timer.unref();
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.inFlight;
  }
}
