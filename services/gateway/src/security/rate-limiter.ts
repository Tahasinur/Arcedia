import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Redis } from 'ioredis';
import { redisEnabled } from '@arcedia/service-kit';
import { CONFIG, type GatewayConfig } from '../config.js';
import { normalizePath } from '../routing/routes.js';
import { rateLimitClient, sameSecret } from './client-ip.js';

const WINDOW_SECONDS = 60;
const AUTH_PATHS =
  /^\/api\/(auth\/(login|register|login\/2fa|google|demo|refresh|2fa(\/|$)|verify-email(\/|$))|users\/me\/password(\/|$))/i;
/** Atomic INCR + EXPIRE so a crash between commands can never leave a permanent TTL=-1 key. */
const ATOMIC_INCR_LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return c
`;

/**
 * Fixed-window limits per client IP stored in Redis, so every gateway replica shares them.
 * Sign-in endpoints get a much smaller budget than normal reads. With Redis off the counters
 * live in this process.
 */
@Injectable()
export class RateLimiter implements OnModuleDestroy {
  private readonly logger = new Logger(RateLimiter.name);
  readonly redis?: Redis;
  private readonly local = new Map<string, number>();
  private localWindow = 0;

  constructor(@Inject(CONFIG) private readonly config: GatewayConfig) {
    if (redisEnabled(config.redisUrl)) {
      this.redis = new Redis(config.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: true,
      });
      this.redis.on('error', (err) => this.logger.warn(`redis error: ${err.message}`));
    }
  }

  private async increment(key: string, window: number): Promise<number> {
    if (!this.redis) {
      if (window !== this.localWindow) {
        this.local.clear(); // keys carry the window, so older ones are never read again
        this.localWindow = window;
      }
      const count = (this.local.get(key) ?? 0) + 1;
      this.local.set(key, count);
      return count;
    }
    if (this.redis.status === 'wait') await this.redis.connect();
    return Number(await this.redis.eval(ATOMIC_INCR_LUA, 1, key, String(WINDOW_SECONDS)));
  }

  bucket(path: string, method: string): { name: 'auth' | 'write' | 'read'; limit: number } {
    if (AUTH_PATHS.test(path)) return { name: 'auth', limit: this.config.rateLimits.auth };
    if (method === 'GET' || method === 'HEAD')
      return { name: 'read', limit: this.config.rateLimits.read };
    return { name: 'write', limit: this.config.rateLimits.write };
  }

  /** Rate-limit check for WebSocket upgrades (bypasses Express middleware). */
  async allowUpgrade(rawIp: string): Promise<boolean> {
    const ip = rateLimitClient(rawIp);
    const window = Math.floor(Date.now() / 1000 / WINDOW_SECONDS);
    const key = `ratelimit:ws:${ip}:${window}`;
    try {
      const count = await this.increment(key, window);
      return count <= this.config.rateLimits.write;
    } catch {
      return true;
    }
  }

  middleware() {
    return async (req: Request, res: Response, next: NextFunction) => {
      const canonical = normalizePath(req.path);
      if (canonical === null) {
        res.status(400).json({ statusCode: 400, message: 'Invalid path' });
        return;
      }
      if (!/^\/api(\/|$)/i.test(canonical) || /^\/api\/webhooks(\/|$)/i.test(canonical))
        return next();
      // Exempt authenticated service-to-service traffic from public IP rate limits.
      if (
        /^\/api\/_svc(\/|$)/i.test(canonical) &&
        sameSecret(req.headers['x-internal-key'], this.config.internalKey)
      ) {
        return next();
      }
      const ip = rateLimitClient(String(req.headers['x-client-ip'])); // set by clientIdentity
      const { name, limit } = this.bucket(canonical, req.method);
      const window = Math.floor(Date.now() / 1000 / WINDOW_SECONDS);
      const key = `ratelimit:${name}:${ip}:${window}`;
      let count: number;
      try {
        count = await this.increment(key, window);
      } catch {
        return next(); // fail open: Redis trouble must not take the API down
      }
      res.setHeader('RateLimit-Limit', String(limit));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - count)));
      if (count > limit) {
        const retryAfter = WINDOW_SECONDS - (Math.floor(Date.now() / 1000) % WINDOW_SECONDS);
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ statusCode: 429, message: 'Too many requests', retryAfter });
        return;
      }
      next();
    };
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
