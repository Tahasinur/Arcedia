import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { Redis } from 'ioredis';
import {
  EVENTS_STREAM,
  type EventEnvelope,
  type EventPayloads,
  type EventType,
} from '@arcedia/contracts';
import { redisEnabled } from '../config.js';

export const EVENT_BUS_OPTIONS = Symbol('EVENT_BUS_OPTIONS');

export interface EventBusOptions {
  /** Service name: used as `source` and as the consumer group. */
  service: string;
  redisUrl: string;
  stream?: string;
  /** Start the consumer loop (off in unit tests). */
  consume?: boolean;
  /** Long blocking reads keep the command count low on hosted Redis. */
  blockMs?: number;
  maxAttempts?: number;
}

type Handler<T extends EventType> = (event: EventEnvelope<T>) => Promise<unknown>;

type XReadGroupReply = [string, [string, string[]][]][] | null;

const PROCESSED_TTL_SECONDS = 7 * 24 * 3600;
const MEMORY_PROCESSED_MAX = 10_000;
const CLAIM_IDLE_MS = 60_000;

/**
 * Buses of every service in this process when Redis is off. Kept on globalThis so services
 * that load their own copy of this module still share it.
 */
const memoryBuses: Set<EventBus> = ((globalThis as any).__arcediaMemoryBuses ??= new Set());

/**
 * Redis Streams event bus. Every service reads the shared stream through its own consumer
 * group, so each event reaches every interested service once and survives restarts.
 * Delivery is at least once: handlers run once per event id (tracked in Redis) and
 * failures are retried, then moved to `<stream>:dlq`. Without Redis (see `redisEnabled`),
 * events dispatch directly to in-process listeners with the same idempotency and retry rules.
 */
@Injectable()
export class EventBus implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(EventBus.name);
  private readonly handlers = new Map<string, Handler<any>[]>();
  private readonly attempts = new Map<string, number>();
  private readonly stream: string;
  private readonly consumer = `${hostname()}-${process.pid}`;
  private writer?: Redis;
  private reader?: Redis;
  private running = false;
  private loop?: Promise<void>;
  private readonly memory: boolean;
  private readonly processed = new Set<string>();
  private readonly inFlight = new Set<string>();
  private readonly retryTimers = new Set<NodeJS.Timeout>();

  constructor(@Inject(EVENT_BUS_OPTIONS) private readonly options: EventBusOptions) {
    this.stream = options.stream ?? EVENTS_STREAM;
    this.memory = !redisEnabled(options.redisUrl);
    if (this.memory && options.consume !== false) memoryBuses.add(this);
  }

  private get redis(): Redis {
    // RESP2 keeps XREADGROUP replies as nested arrays.
    if (!this.writer) {
      this.writer = new Redis(this.options.redisUrl, { protocol: 2, maxRetriesPerRequest: 3 });
      this.writer.on('error', (error) => this.logger.warn(`redis writer error: ${error.message}`));
    }
    return this.writer;
  }

  on<T extends EventType>(type: T, handler: Handler<T>) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }

  build<T extends EventType>(
    type: T,
    data: EventPayloads[T],
    correlationId?: string,
  ): EventEnvelope<T> {
    return {
      id: randomUUID(),
      type,
      source: this.options.service,
      occurredAt: new Date().toISOString(),
      correlationId: correlationId ?? randomUUID(),
      data,
    };
  }

  async publish<T extends EventType>(type: T, data: EventPayloads[T], correlationId?: string) {
    return this.publishEnvelope(this.build(type, data, correlationId));
  }

  /** Used by the transactional outbox relay, which stores fully built envelopes. */
  async publishEnvelope(event: EventEnvelope) {
    if (this.memory) {
      // Asynchronous, like a stream consumer: a slow or failing handler never blocks the publisher.
      for (const bus of memoryBuses) {
        if (bus.stream === this.stream) setImmediate(() => void bus.deliver(event));
      }
      return event;
    }
    await this.redis.call(
      'XADD',
      this.stream,
      'MAXLEN',
      '~',
      '50000',
      '*',
      'event',
      JSON.stringify(event),
    );
    return event;
  }

  /** In-memory delivery (Redis off): runs the handlers once per event id, with retries. */
  async deliver(event: EventEnvelope, attempt = 1): Promise<void> {
    const handlers = this.handlers.get(event.type) ?? [];
    if (handlers.length === 0 || this.processed.has(event.id) || this.inFlight.has(event.id)) {
      return;
    }
    this.inFlight.add(event.id);
    try {
      for (const handler of handlers) await handler(event);
      this.processed.add(event.id);
      if (this.processed.size > MEMORY_PROCESSED_MAX) {
        this.processed.delete(this.processed.values().next().value!);
      }
      this.logger.log(`handled ${event.type} (${event.correlationId})`);
    } catch (error) {
      this.logger.error(`${event.type} failed (attempt ${attempt}): ${String(error)}`);
      if (attempt >= (this.options.maxAttempts ?? 5)) {
        this.logger.error(`${event.type} dropped after ${attempt} attempts (${event.id})`);
        return;
      }
      const delayMs = Math.min(30_000, 1000 * 2 ** (attempt - 1));
      const timer = setTimeout(() => {
        this.retryTimers.delete(timer);
        void this.deliver(event, attempt + 1);
      }, delayMs);
      this.retryTimers.add(timer);
      timer.unref();
    } finally {
      this.inFlight.delete(event.id);
    }
  }

  /** Handles one raw entry. Exposed for tests. */
  async dispatch(entryId: string, raw: string | undefined): Promise<void> {
    const group = this.options.service;
    let event: EventEnvelope;
    try {
      event = JSON.parse(raw ?? '') as EventEnvelope;
      if (!event.id || !event.type) throw new Error('incomplete envelope');
    } catch {
      await this.deadLetter(entryId, raw, 'malformed');
      return;
    }
    const handlers = this.handlers.get(event.type) ?? [];
    const key = `processed:${group}:${event.id}`;
    if (handlers.length === 0 || (await this.redis.exists(key))) {
      await this.ack(entryId);
      return;
    }
    try {
      for (const handler of handlers) await handler(event);
      await this.redis.set(key, '1', 'EX', PROCESSED_TTL_SECONDS);
      await this.ack(entryId);
      this.logger.log(`handled ${event.type} (${event.correlationId})`);
    } catch (error) {
      const attempt = (this.attempts.get(entryId) ?? 0) + 1;
      this.attempts.set(entryId, attempt);
      this.logger.error(`${event.type} failed (attempt ${attempt}): ${String(error)}`);
      if (attempt >= (this.options.maxAttempts ?? 5)) {
        await this.deadLetter(entryId, raw, String(error));
      }
    }
  }

  async poll(pending = false): Promise<number> {
    if (!this.reader) {
      this.reader = new Redis(this.options.redisUrl, { protocol: 2, maxRetriesPerRequest: null });
      this.reader.on('error', (error) => this.logger.warn(`redis reader error: ${error.message}`));
    }
    const args: (string | number)[] = ['GROUP', this.options.service, this.consumer, 'COUNT', 50];
    if (!pending) args.push('BLOCK', this.options.blockMs ?? 20_000);
    args.push('STREAMS', this.stream, pending ? '0' : '>');
    const reply = (await this.reader.call('XREADGROUP', ...args)) as XReadGroupReply;
    let count = 0;
    for (const [, entries] of reply ?? []) {
      for (const [id, fields] of entries) {
        const flat = fields ?? [];
        const idx = flat.indexOf('event');
        await this.dispatch(id, idx >= 0 ? flat[idx + 1] : undefined);
        count += 1;
      }
    }
    return count;
  }

  /** Reclaims pending entries abandoned by crashed consumers (previous PIDs/replicas). */
  async reclaimIdle(minIdleMs = CLAIM_IDLE_MS): Promise<number> {
    const reply = (await this.redis.call(
      'XAUTOCLAIM',
      this.stream,
      this.options.service,
      this.consumer,
      minIdleMs,
      '0-0',
      'COUNT',
      50,
    )) as [string, [string, string[]][], ...unknown[]] | null;
    const entries = reply?.[1] ?? [];
    for (const [id, fields] of entries) {
      const flat = fields ?? [];
      const idx = flat.indexOf('event');
      await this.dispatch(id, idx >= 0 ? flat[idx + 1] : undefined);
    }
    return entries.length;
  }

  async ensureGroup() {
    try {
      await this.redis.call('XGROUP', 'CREATE', this.stream, this.options.service, '0', 'MKSTREAM');
    } catch (error) {
      if (!String(error).includes('BUSYGROUP')) throw error;
    }
  }

  onApplicationBootstrap() {
    if (this.memory) return;
    if (this.options.consume === false || this.handlers.size === 0) return;
    this.running = true;
    this.loop = this.run();
  }

  async onModuleDestroy() {
    memoryBuses.delete(this);
    for (const timer of this.retryTimers) clearTimeout(timer);
    this.retryTimers.clear();
    this.running = false;
    for (const cancel of this.sleepResolvers) cancel();
    this.sleepResolvers.clear();
    this.reader?.disconnect();
    await this.loop?.catch(() => undefined);
    await this.writer?.quit().catch(() => undefined);
  }

  private readonly sleepResolvers = new Set<() => void>();

  private sleep(ms: number): Promise<void> {
    if (!this.running) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.sleepResolvers.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      timer.unref?.();
      this.sleepResolvers.add(finish);
    });
  }

  private async run() {
    let recovered = false;
    let lastReclaim = 0;
    while (this.running) {
      try {
        await this.ensureGroup();
        const now = Date.now();
        if (now - lastReclaim >= CLAIM_IDLE_MS) {
          await this.reclaimIdle().catch((error) =>
            this.logger.warn(`reclaimIdle skipped: ${String(error)}`),
          );
          lastReclaim = now;
        }
        if (!recovered || this.attempts.size > 0) {
          if (this.attempts.size > 0) {
            const maxAttempt = Math.max(...this.attempts.values());
            const delayMs = Math.min(30_000, 1000 * 2 ** (maxAttempt - 1));
            await this.sleep(delayMs);
            if (!this.running) return;
          }
          await this.poll(true);
          recovered = true;
        }
        await this.poll(false);
      } catch (error) {
        if (!this.running) return;
        this.logger.error(`consumer loop error: ${String(error)}`);
        await this.sleep(3000);
      }
    }
  }

  private async ack(entryId: string) {
    this.attempts.delete(entryId);
    await this.redis.call('XACK', this.stream, this.options.service, entryId);
  }

  private async deadLetter(entryId: string, raw: string | undefined, reason: string) {
    await this.redis.call(
      'XADD',
      `${this.stream}:dlq`,
      '*',
      'event',
      raw ?? '',
      'reason',
      reason,
      'group',
      this.options.service,
    );
    await this.ack(entryId);
  }
}
