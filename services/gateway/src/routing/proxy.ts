import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { ServerResponse } from 'node:http';
import { createProxyMiddleware, type RequestHandler } from 'http-proxy-middleware';
import { SERVICES, type ServiceName } from '../config.js';
import type { ServiceRegistry } from '../resilience/registry.js';
import { sameSecret } from '../security/client-ip.js';
import { isInternalPath, normalizePath, resolveRoute, rewriteCanonicalUrl } from './routes.js';

const logger = new Logger('Proxy');

/** Paths answered by the gateway itself (composition endpoints). */
const GATEWAY_OWNED = [/^\/api\/storefront\//i, /^\/api\/health(\/|$)/i, /^\/api\/docs\//i];

function unavailable(
  res: ServerResponse,
  service: ServiceName,
  reason: string,
  retryAfterMs: number,
) {
  if (res.headersSent) return void res.end();
  const retry = Math.ceil(retryAfterMs / 1000);
  res.writeHead(503, {
    'Content-Type': 'application/json',
    ...(retry > 0 && { 'Retry-After': String(retry) }),
  });
  res.end(
    JSON.stringify({
      statusCode: 503,
      message: `The ${service} service is unavailable`,
      reason,
      service,
    }),
  );
}

/**
 * One proxy per service. `/api/<prefix>/...` → `<service>/<prefix>/...`, with the circuit
 * breaker in front, streaming bodies (no parsing) and an isolated WebSocket upgrade proxy
 * invoked exclusively through `attachWebsockets` (never auto-subscribed via `ws: true`).
 */
export function createProxies(registry: ServiceRegistry, internalKey: string) {
  const proxies = Object.fromEntries(
    SERVICES.map((service) => {
      const breaker = registry.breakers[service];
      const proxy = createProxyMiddleware<Request, Response>({
        target: registry.url(service),
        changeOrigin: true,
        ws: false,
        pathRewrite: (path) => rewriteCanonicalUrl(path, /^\/api(?=\/|$)/i),
        proxyTimeout: service === 'ai' ? 60_000 : 15_000,
        on: {
          proxyRes: (proxyRes) => {
            if ((proxyRes.statusCode ?? 500) >= 500) breaker.failure();
            else breaker.success();
          },
          error: (error, _req, res) => {
            breaker.failure();
            logger.warn(`${service}: ${error.message}`);
            if ('writeHead' in res)
              unavailable(res, service, 'upstream_error', breaker.retryAfterMs());
          },
        },
      });
      return [service, proxy];
    }),
  ) as Record<ServiceName, RequestHandler<Request, Response>>;

  const websocket = createProxyMiddleware<Request, Response>({
    target: registry.url('engagement'),
    changeOrigin: true,
    ws: false,
    pathRewrite: (path) => rewriteCanonicalUrl(path, /^\/api(?=\/|$)/i),
    on: {
      error: (error, _req, socket) => {
        registry.breakers.engagement.failure();
        logger.warn(`engagement ws: ${error.message}`);
        if ('destroy' in socket && typeof socket.destroy === 'function') socket.destroy();
      },
    },
  });

  // Service-to-service calls between separately hosted containers (the free demo has no
  // private network): `/api/_svc/<service>/<path>` → `<service>/<path>`, internal key required.
  const direct = Object.fromEntries(
    SERVICES.map((service) => [
      service,
      createProxyMiddleware<Request, Response>({
        target: registry.url(service),
        changeOrigin: true,
        ws: false,
        pathRewrite: (path) =>
          rewriteCanonicalUrl(path, new RegExp(`^/api/_svc/${service}(?=/|$)`, 'i')),
        proxyTimeout: 30_000,
        on: {
          error: (error, _req, res) => {
            logger.warn(`_svc/${service}: ${error.message}`);
            if ('writeHead' in res) unavailable(res, service, 'upstream_error', 0);
          },
        },
      }),
    ]),
  ) as Record<ServiceName, RequestHandler<Request, Response>>;

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    const canonical = normalizePath(req.path);
    if (canonical === null) {
      res.status(400).json({ statusCode: 400, message: 'Invalid path' });
      return;
    }
    if (!/^\/api(\/|$)/i.test(canonical) || GATEWAY_OWNED.some((re) => re.test(canonical)))
      return next();
    const svc = /^\/api\/_svc\/([a-z]+)(\/|$)/i.exec(canonical);
    if (svc) {
      const service = svc[1].toLowerCase() as ServiceName;
      if (!SERVICES.includes(service) || !sameSecret(req.headers['x-internal-key'], internalKey)) {
        res.status(404).json({ statusCode: 404, message: 'Not found' });
        return;
      }
      return direct[service](req, res, next);
    }
    const path = canonical.slice('/api'.length);
    if (isInternalPath(path)) {
      res.status(404).json({ statusCode: 404, message: 'Not found' });
      return;
    }
    const route = resolveRoute(path);
    if (!route) return next();
    const breaker = registry.breakers[route.service];
    if (!breaker.canRequest())
      return unavailable(res, route.service, 'circuit_open', breaker.retryAfterMs());
    // The AI service has a public address of its own, so it only answers calls with the key.
    if (route.service === 'ai') req.headers['x-internal-key'] = internalKey;
    else delete req.headers['x-internal-key'];
    return proxies[route.service](req, res, next);
  };

  return { middleware, websocket };
}
