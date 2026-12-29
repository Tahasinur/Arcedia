import { describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@arcedia/contracts';
import { OutboxRelay } from './pg-outbox.js';

const envelope = (id: string): EventEnvelope => ({
  id,
  type: 'order.placed',
  source: 'orders',
  occurredAt: new Date().toISOString(),
  correlationId: id,
  data: {
    orderId: id,
    buyerId: 'b',
    buyerEmail: 'b@x.test',
    currency: 'USD',
    total: 100,
    lines: [],
  },
});

describe('OutboxRelay', () => {
  it('commits each published event individually so a mid-batch failure never rolls back earlier events', async () => {
    const queue = [
      { id: '1', payload: envelope('e1'), published: false },
      { id: '2', payload: envelope('e2'), published: false },
    ];
    let committed: string[] = [];

    const pool = {
      connect: vi.fn(async () => {
        let txPending: string | null = null;
        return {
          query: vi.fn(async (sql: string, params?: unknown[]) => {
            if (sql === 'BEGIN') return { rows: [] };
            if (sql.includes('SELECT id, payload FROM outbox')) {
              const next = queue.find((r) => !r.published);
              return { rows: next ? [next] : [] };
            }
            if (sql.startsWith('UPDATE outbox SET published_at')) {
              txPending = String(params?.[0]);
              return { rows: [] };
            }
            if (sql === 'COMMIT') {
              if (txPending) {
                const row = queue.find((r) => r.id === txPending);
                if (row) row.published = true;
                committed.push(txPending);
                txPending = null;
              }
              return { rows: [] };
            }
            if (sql === 'ROLLBACK') {
              txPending = null;
              return { rows: [] };
            }
            return { rows: [] };
          }),
          release: vi.fn(),
        };
      }),
    };

    const bus = {
      publishEnvelope: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('redis down')),
    };

    const relay = new OutboxRelay(pool as never, bus as never);
    await expect(relay.publishPending(10)).rejects.toThrow('redis down');
    // Row 1 stayed committed even though row 2 failed to publish!
    expect(committed).toEqual(['1']);
    expect(queue[0].published).toBe(true);
    expect(queue[1].published).toBe(false);
  });

  it('halts pending loop immediately when stop() is called', async () => {
    const connect = vi.fn();
    const relay = new OutboxRelay({ connect } as never, {} as never);
    await relay.stop();
    expect(await relay.publishPending(10)).toBe(0);
    expect(connect).not.toHaveBeenCalled();
  });
});
