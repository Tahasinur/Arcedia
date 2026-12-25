import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { Server } from 'node:http';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HealthRegistry, isProduction, metricsMiddleware } from '@arcedia/service-kit';
import { CONFIG, SERVICES, type GatewayConfig } from './config.js';
import { ServiceRegistry } from './resilience/registry.js';
import { createProxies } from './routing/proxy.js';
import { clientIdentity } from './security/client-ip.js';
import { RateLimiter } from './security/rate-limiter.js';

/** The API answers with JSON, so browsers need no rights at all on its pages. */
function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (isProduction()) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  if (req.path.startsWith('/api/'))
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
  app.use(app.get(RateLimiter).middleware());
  const proxies = createProxies(app.get(ServiceRegistry), config.internalKey);
  app.use(proxies.middleware);
  app.enableShutdownHooks();

  if (config.docs) setupDocs(app);
  return {
    /** Forward WebSocket upgrades (realtime chat and notifications) to engagement. */
    attachWebsockets(server: Server) {
      server.on('upgrade', (req, socket, head) => {
        if (req.url?.startsWith('/api/realtime'))
          proxies.websocket.upgrade(req as never, socket as never, head);
        else socket.destroy();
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
