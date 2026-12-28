import { HttpException, HttpStatus, Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { HealthRegistry, redisEnabled } from '@arcedia/service-kit';
import { CONFIG, type IdentityConfig } from '../config.js';

const MAX_FAILURES = 5;
const MAX_ACCOUNT_FAILURES = 50;
const MAX_CODES = 5;
const WINDOW_SECONDS = 15 * 60;

/**
 * Brute-force protection over 15 minutes. Passwords: 5 failures from one address lock the
 * account for that address only, so a stranger cannot lock the owner out; 50 failures from
 * anywhere lock it for everyone. Two-factor codes have their own counter, which a correct
 * password never resets. Counters live in Redis, or in this process when Redis is off.
 */
@Injectable()
export class LoginThrottleService implements OnModuleDestroy {
  readonly redis?: Redis;
  private readonly local = new Map<string, { count: number; expiresAt: number }>();

  constructor(@Inject(CONFIG) config: IdentityConfig, health: HealthRegistry) {
    if (redisEnabled(config.redisUrl)) {
      const redis = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      this.redis = redis;
      health.add('redis', () => redis.ping());
    }
  }

  private keys(email: string, ip = 'unknown') {
    const account = `login-failures:${email.toLowerCase()}`;
    return [
      { key: `${account}:${ip}`, max: MAX_FAILURES },
      { key: account, max: MAX_ACCOUNT_FAILURES },
    ];
  }

  private localEntry(key: string) {
    const entry = this.local.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.local.delete(key);
      return undefined;
    }
    return entry;
  }

  private async read(key: string) {
    if (this.redis) return Number(await this.redis.get(key));
    return this.localEntry(key)?.count ?? 0;
  }

  private async increment(key: string) {
    if (this.redis) {
      const count = await this.redis.incr(key);
      if (count === 1) await this.redis.expire(key, WINDOW_SECONDS);
      return count;
    }
    if (this.local.size > 10_000) for (const old of this.local.keys()) this.localEntry(old);
    const entry = this.localEntry(key) ?? {
      count: 0,
      expiresAt: Date.now() + WINDOW_SECONDS * 1000,
    };
    entry.count += 1;
    this.local.set(key, entry);
    return entry.count;
  }

  private async clear(key: string) {
    if (this.redis) await this.redis.del(key);
    else this.local.delete(key);
  }

  private async tooMany(key: string) {
    const entry = this.localEntry(key);
    const retryAfter = this.redis
      ? await this.redis.ttl(key)
      : Math.ceil(((entry?.expiresAt ?? Date.now()) - Date.now()) / 1000);
    return new HttpException(
      { statusCode: 429, message: 'Too many failed attempts. Try again later.', retryAfter },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async assertNotLocked(email: string, ip?: string) {
    for (const { key, max } of this.keys(email, ip))
      if ((await this.read(key)) >= max) throw await this.tooMany(key);
  }

  /** Returns true when this failure locked the account. */
  async registerFailure(email: string, ip?: string): Promise<boolean> {
    let locked = false;
    for (const { key, max } of this.keys(email, ip))
      if ((await this.increment(key)) === max) locked = true;
    return locked;
  }

  /** The right password clears this address only, not the count for the whole account. */
  async reset(email: string, ip?: string) {
    await this.clear(this.keys(email, ip)[0].key);
  }

  /** Counts a two-factor attempt before the code is checked, so parallel guesses count too. */
  async spendCodeAttempt(userId: string) {
    const key = `code-attempts:${userId}`;
    if ((await this.increment(key)) > MAX_CODES) throw await this.tooMany(key);
  }

  async resetCodeAttempts(userId: string) {
    await this.clear(`code-attempts:${userId}`);
  }

  /** Checks whether an MFA token `jti` was already spent without consuming an attempt. */
  async isMfaTokenUsed(jti: string): Promise<boolean> {
    const key = `mfa-used:${jti}`;
    if (this.redis) return (await this.redis.exists(key)) === 1;
    return Boolean(this.localEntry(key));
  }

  /** Atomically marks an MFA token `jti` as spent. Returns false if already consumed (replay). */
  async consumeMfaToken(jti: string, ttlSeconds = 360): Promise<boolean> {
    const key = `mfa-used:${jti}`;
    if (this.redis) {
      const res = await this.redis.set(key, '1', 'EX', ttlSeconds, 'NX');
      return res === 'OK';
    }
    if (this.local.size > 10_000) for (const old of this.local.keys()) this.localEntry(old);
    if (this.localEntry(key)) return false;
    this.local.set(key, { count: 1, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
