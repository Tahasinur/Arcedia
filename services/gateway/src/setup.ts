import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { Server } from 'node:http';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HealthRegistry, isProduction, metricsMiddleware } from '@arcedia/service-kit';
import { CONFIG, SERVICES, type GatewayConfig } from './config.js';
import { ServiceRegistry } from './resilience/registry.js';
import { createProxies } from './routing/proxy.js';
import { isInternalPath, normalizePath } from './routing/routes.js';
import { applyClientIdentity, clientIdentity } from './security/client-ip.js';
import { RateLimiter } from './security/rate-limiter.js';

/** The API answers with JSON, so browsers need no rights at all on its pages. */
function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (isProduction()) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  const canonical = normalizePath(req.path) ?? req.path;
  if (/^\/api(\/|$)/i.test(canonical))
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  next();
}

/** Order matters: metrics → who is calling → CORS → rate limit → proxies → the gateway's own routes. */
export function configureGateway(app: INestApplication) {
  const config = app.get<GatewayConfig>(CONFIG);
  app.get(HealthRegistry).service = 'gateway';
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use(metricsMiddleware('gateway'));
  app.use(securityHeaders);
  app.use(clientIdentity(config.webKey));
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    exposedHeaders: ['x-request-id', 'Retry-After'],
  });
  const rateLimiter = app.get(RateLimiter);
  const registry = app.get(ServiceRegistry);
  app.use(rateLimiter.middleware());
  const proxies = createProxies(registry, config.internalKey);
  app.use(proxies.middleware);
  app.enableShutdownHooks();

  if (config.docs) setupDocs(app);
  return {
    /** Forward WebSocket upgrades (realtime chat and notifications) to engagement with full perimeter checks. */
    attachWebsockets(server: Server) {
      const allowedOrigins = new Set(config.corsOrigins.map((o) => o.trim()).filter(Boolean));
      const reject = (socket: import('node:stream').Duplex, status: number, text: string) => {
        socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n\r\n`);
      };
      server.on('upgrade', (req, socket, head) => {
        void (async () => {
          const canonical = normalizePath(req.url ?? '');
          if (
            canonical === null ||
            !/^\/api\/realtime(\/|$)/i.test(canonical) ||
            isInternalPath(canonical.slice('/api'.length))
          ) {
            return reject(socket, 404, 'Not Found');
          }
          const origin = req.headers.origin;
          if (origin && allowedOrigins.size > 0 && !allowedOrigins.has(origin)) {
            return reject(socket, 403, 'Forbidden');
          }
          delete req.headers['x-internal-key'];
          const ip = applyClientIdentity(req, config.webKey);
          if (!(await rateLimiter.allowUpgrade(ip))) {
            return reject(socket, 429, 'Too Many Requests');
          }
          if (!registry.breakers.engagement.canRequest()) {
            return reject(socket, 503, 'Service Unavailable');
          }
          proxies.websocket.upgrade(req as never, socket as never, head);
        })().catch(() => socket.destroy());
      });
    },
  };
}

function setupDocs(app: INestApplication) {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Arcedia · API gateway')
      .setDescription(
        'Single entry point. Pick a service in the selector (top right) to browse its API.',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'openapi.json',
    explorer: true,
    swaggerOptions: {
      urls: [
        { url: '/openapi.json', name: 'gateway' },
        ...SERVICES.map((s) => ({ url: `/api/docs/${s}/openapi.json`, name: s })),
      ],
      persistAuthorization: true,
    },
  });
}
