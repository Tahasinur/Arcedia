import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import client from 'prom-client';
import { isProduction, optionalServiceEnv } from './config.js';

function safeEqual(a: string, b: string) {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const registry = new client.Registry();
let initialised = false;

const httpDuration = new client.Histogram({
  name: 'http_server_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['service', 'method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [registry],
});

export function metricsRegistry(): client.Registry {
  if (!initialised) {
    client.collectDefaultMetrics({ register: registry });
    initialised = true;
  }
  return registry;
}

/**
 * Records one histogram sample per request, labelled by the matched route. In production
 * `/metrics` needs the internal key.
 */
export function metricsMiddleware(service: string) {
  metricsRegistry();
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/metrics') {
      const key = optionalServiceEnv(service, 'INTERNAL_API_KEY');
      const provided = req.headers['x-internal-key'];
      if (isProduction() && (!key || typeof provided !== 'string' || !safeEqual(provided, key)))
        return void res.status(404).end();
      res.setHeader('Content-Type', registry.contentType);
      void registry
        .metrics()
        .then((body) => res.end(body))
        .catch(() => {
          if (!res.headersSent) res.status(500).end('Metrics unavailable');
        });
      return;
    }
    const end = httpDuration.startTimer();
    res.on('finish', () => {
      const route = (req.route?.path as string | undefined) ?? 'unmatched';
      end({ service, method: req.method, route, status: String(res.statusCode) });
    });
    next();
  };
}
