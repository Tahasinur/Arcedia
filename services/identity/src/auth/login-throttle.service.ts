import { HttpException, HttpStatus, Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { HealthRegistry, redisEnabled } from '@arcedia/service-kit';
import { CONFIG, type IdentityConfig } from '../config.js';

const MAX_FAILURES = 5;
const WINDOW_SECONDS = 15 * 60;

/**
 * Brute-force protection: 5 failed attempts per account lock it for 15 minutes. Counters live
 * in Redis, or in this process when Redis is off.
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

  private key(email: string) {
    return `login-failures:${email.toLowerCase()}`;
  }

  private localEntry(key: string) {
    const entry = this.local.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.local.delete(key);
      return undefined;
    }
    return entry;
  }

  async assertNotLocked(email: string) {
    const key = this.key(email);
    let failures: number;
    let ttl: number;
    if (this.redis) {
      failures = Number(await this.redis.get(key));
      ttl = failures >= MAX_FAILURES ? await this.redis.ttl(key) : 0;
    } else {
      const entry = this.localEntry(key);
      failures = entry?.count ?? 0;
      ttl = entry ? Math.ceil((entry.expiresAt - Date.now()) / 1000) : 0;
    }
    if (failures >= MAX_FAILURES) {
      throw new HttpException(
        { statusCode: 429, message: 'Too many failed attempts. Try again later.', retryAfter: ttl },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Returns true when this failure locked the account. */
  async registerFailure(email: string): Promise<boolean> {
    const key = this.key(email);
    let failures: number;
    if (this.redis) {
      failures = await this.redis.incr(key);
      if (failures === 1) await this.redis.expire(key, WINDOW_SECONDS);
    } else {
      const entry = this.localEntry(key) ?? {
        count: 0,
        expiresAt: Date.now() + WINDOW_SECONDS * 1000,
      };
      entry.count += 1;
      this.local.set(key, entry);
      failures = entry.count;
    }
    return failures === MAX_FAILURES;
  }

  async reset(email: string) {
    if (this.redis) await this.redis.del(this.key(email));
    else this.local.delete(this.key(email));
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
