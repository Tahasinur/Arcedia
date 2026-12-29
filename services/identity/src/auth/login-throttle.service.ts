import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { HealthRegistry, redisEnabled } from '@arcedia/service-kit';
import { CONFIG, type IdentityConfig } from '../config.js';

const MAX_FAILURES = 5;
const MAX_ACCOUNT_FAILURES = 50;
const MAX_CODES = 5;
const WINDOW_SECONDS = 15 * 60;
const MAX_LOCAL_KEYS = 10_000;
/** Atomic INCR + EXPIRE so a mid-flight crash can never create a permanent TTL=-1 lockout key. */
const ATOMIC_INCR_LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return c
`;

/**
 * Brute-force protection over 15 minutes. Passwords: 5 failures from one address lock the
 * account for that address only, so a stranger cannot lock the owner out; 50 failures from
 * anywhere lock it for everyone. Two-factor codes have their own counter, which a correct
 * password never resets. Counters live in Redis (falling back to a bounded in-memory map on
 * transient Redis failure so login stays available), or in this process when Redis is off.
 */
@Injectable()
export class LoginThrottleService implements OnModuleDestroy {
  private readonly logger = new Logger(LoginThrottleService.name);
  readonly redis?: Redis;
  private readonly local = new Map<string, { count: number; expiresAt: number }>();

  constructor(@Inject(CONFIG) config: IdentityConfig, health: HealthRegistry) {
    if (redisEnabled(config.redisUrl)) {
      const redis = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      redis.on('error', (err) => this.logger.warn(`redis error: ${err.message}`));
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

  private pruneLocal() {
    if (this.local.size <= MAX_LOCAL_KEYS) return;
    const now = Date.now();
    for (const [k, v] of this.local) {
      if (v.expiresAt <= now) this.local.delete(k);
    }
    while (this.local.size > MAX_LOCAL_KEYS) {
      const oldest = this.local.keys().next().value;
      if (oldest === undefined) break;
      this.local.delete(oldest);
    }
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
    if (this.redis) {
      try {
        return Number(await this.redis.get(key));
      } catch (err) {
        this.logger.warn(`redis read fallback for ${key}: ${(err as Error).message}`);
      }
    }
    return this.localEntry(key)?.count ?? 0;
  }

  private async increment(key: string) {
    if (this.redis) {
      try {
        return Number(await this.redis.eval(ATOMIC_INCR_LUA, 1, key, String(WINDOW_SECONDS)));
      } catch (err) {
        this.logger.warn(`redis increment fallback for ${key}: ${(err as Error).message}`);
      }
    }
    this.pruneLocal();
    const entry = this.localEntry(key) ?? {
      count: 0,
      expiresAt: Date.now() + WINDOW_SECONDS * 1000,
    };
    entry.count += 1;
    this.local.set(key, entry);
    return entry.count;
  }

  private async clear(key: string) {
    if (this.redis) {
      try {
        await this.redis.del(key);
      } catch (err) {
        this.logger.warn(`redis clear fallback for ${key}: ${(err as Error).message}`);
      }
    }
    this.local.delete(key);
  }

  private async tooMany(key: string) {
    const entry = this.localEntry(key);
    let retryAfter = Math.ceil(((entry?.expiresAt ?? Date.now()) - Date.now()) / 1000);
    if (this.redis) {
      try {
        retryAfter = await this.redis.ttl(key);
      } catch {
        // Keep local estimate
      }
    }
    return new HttpException(
      {
        statusCode: 429,
        message: 'Too many failed attempts. Try again later.',
        retryAfter: Math.max(1, retryAfter),
      },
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
    if (this.redis) {
      try {
        return (await this.redis.exists(key)) === 1;
      } catch (err) {
        this.logger.warn(`redis exists fallback for ${key}: ${(err as Error).message}`);
      }
    }
    return Boolean(this.localEntry(key));
  }

  /** Atomically marks an MFA token `jti` as spent. Returns false if already consumed (replay). */
  async consumeMfaToken(jti: string, ttlSeconds = 360): Promise<boolean> {
    return this.consumeOnce(`mfa-used:${jti}`, ttlSeconds);
  }

  /** Atomically marks a TOTP 30s time-step as used for a user to block replay (RFC 6238). */
  async consumeTotpStep(userId: string, step: number, ttlSeconds = 120): Promise<boolean> {
    return this.consumeOnce(`totp-step:${userId}:${step}`, ttlSeconds);
  }

  private async consumeOnce(key: string, ttlSeconds: number): Promise<boolean> {
    if (this.redis) {
      try {
        const res = await this.redis.set(key, '1', 'EX', ttlSeconds, 'NX');
        return res === 'OK';
      } catch (err) {
        this.logger.warn(`redis consume fallback for ${key}: ${(err as Error).message}`);
      }
    }
    this.pruneLocal();
    if (this.localEntry(key)) return false;
    this.local.set(key, { count: 1, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
