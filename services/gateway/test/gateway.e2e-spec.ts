import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Redis } from 'ioredis';
import { redisEnabled } from '@arcedia/service-kit';
import request from 'supertest';
import { rateLimitClient } from '../src/security/client-ip.js';

async function upstream(
  handler: (url: string, body: string, headers: Record<string, unknown>) => [number, unknown],
) {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const [status, payload] = handler(req.url ?? '', body, req.headers);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe('Gateway (e2e)', () => {
  let app: INestApplication;
  let servers: Server[] = [];
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const catalog = await upstream((url, body, headers) =>
      url === '/health'
        ? [200, { status: 'up' }]
        : [
            200,
            {
              url,
              body,
              auth: headers.authorization ?? null,
              ip: headers['x-client-ip'],
              key: headers['x-internal-key'] ?? null,
              web: headers['x-web-key'] ?? null,
            },
          ],
    );
    const identity = await upstream((url) =>
      url === '/health' ? [200, { status: 'up' }] : [200, { url }],
    );
    servers = [catalog.server, identity.server];
    process.env.GATEWAY_CATALOG_URL = catalog.url;
    process.env.GATEWAY_AI_URL = catalog.url;
    process.env.GATEWAY_IDENTITY_URL = identity.url;
    process.env.GATEWAY_ORDERS_URL = 'http://127.0.0.1:1';
    process.env.BREAKER_THRESHOLD = '2';
    process.env.RATE_LIMIT_AUTH = '3';
    process.env.REDIS_URL ??= process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/12';
    process.env.LOG_LEVEL = 'silent';
    // REDIS_URL=disabled (or TEST_REDIS_URL=disabled) runs the suite with the in-process rate limiter.
    if (redisEnabled(process.env.REDIS_URL)) {
      const r = new Redis(process.env.REDIS_URL);
      try {
        await r.flushdb();
      } finally {
        r.disconnect();
      }
    }

    const { AppModule } = await import('../src/app.module.js');
    const { configureGateway } = await import('../src/setup.js');
    app = await NestFactory.create(AppModule, { bodyParser: false, logger: false });
    configureGateway(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    servers.forEach((s) => s.close());
  });

  it('forwards /api/<resource> to the owning service without the prefix', async () => {
    const res = await http().get('/api/products?q=phone').expect(200);
    expect(res.body.url).toBe('/products?q=phone');
  });

  it('streams bodies and forwards the Authorization header', async () => {
    const res = await http()
      .post('/api/seller/products')
      .set('Authorization', 'Bearer abc')
      .send({ title: 'x' })
      .expect(200);
    expect(JSON.parse(res.body.body)).toEqual({ title: 'x' });
    expect(res.body.auth).toBe('Bearer abc');
  });

  it('never exposes internal endpoints', async () => {
    await http().post('/api/internal/quote').expect(404);
    await http().post('/api/users/internal/lookup').expect(404);
    await http().post('/api/users/INTERNAL/lookup').expect(404);
  });

  it('lets other containers reach a service directly only with the internal key', async () => {
    await http().get('/api/_svc/catalog/internal/products/export').expect(404);
    await http()
      .get('/api/_svc/catalog/internal/products/export')
      .set('x-internal-key', 'wrong')
      .expect(404);
    await http().get('/api/_svc/nope/health').set('x-internal-key', 'dev-internal-key').expect(404);
    const res = await http()
      .get('/api/_svc/catalog/internal/products/export?ids=a')
      .set('x-internal-key', 'dev-internal-key')
      .expect(200);
    expect(res.body.url).toBe('/internal/products/export?ids=a');
  });

  it('fails fast with 503 once a service circuit opens', async () => {
    await http().get('/api/orders').expect(503);
    await http().get('/api/orders').expect(503);
    const res = await http().get('/api/orders').expect(503);
    expect(res.body.reason).toBe('circuit_open');
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('rate-limits sign-in attempts per visitor of the website', async () => {
    const from = (ip: string, path = '/api/auth/login') =>
      http().post(path).set({ 'x-client-ip': ip, 'x-web-key': 'dev-web-key' }).send({});
    for (let i = 0; i < 3; i++) await from('9.9.9.9').expect(200);
    await from('9.9.9.9').expect(429);
    await from('9.9.9.9', '/api/auth/LOGIN').expect(429);
    await from('8.8.8.8').expect(200);
  });

  it('ignores a made-up client address, so the limit cannot be dodged', async () => {
    const from = (ip: string, key = 'guess') =>
      http().post('/api/auth/login').set({ 'x-client-ip': ip, 'x-web-key': key }).send({});
    for (let i = 0; i < 3; i++) await from(`7.7.7.${i}`).expect(200);
    await from('7.7.7.9').expect(429);
    await http().post('/api/auth/login').set('x-client-ip', '7.7.7.10').send({}).expect(429);
  });

  it('tells services the real client and passes no keys on', async () => {
    const sent = { 'x-client-ip': '1.2.3.4', 'x-internal-key': 'guess', 'x-web-key': 'guess' };
    const { body } = await http().get('/api/products').set(sent).expect(200);
    expect(body).toMatchObject({ key: null, web: null });
    expect(body.ip).toMatch(/127\.0\.0\.1|::1/);
    const ai = await http().get('/api/ai/search?q=x').set(sent).expect(200);
    expect(ai.body.key).toBe('dev-internal-key');
  });

  it('counts a whole IPv6 network as one client', () => {
    expect(rateLimitClient('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(rateLimitClient('2001:0DB8:1:2::9')).toBe('2001:db8:1:2::/64');
    expect(rateLimitClient('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(rateLimitClient('::ffff:10.0.0.1')).toBe('10.0.0.1');
    expect(rateLimitClient('10.0.0.1')).toBe('10.0.0.1');
  });

  it('sends security headers', async () => {
    const { headers } = await http().get('/api/products').expect(200);
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers['x-powered-by']).toBeUndefined();
  });

  it('keeps metrics and documentation private in production', async () => {
    await http().get('/metrics').expect(200);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('INTERNAL_API_KEY', 'private');
    await http().get('/metrics').expect(404);
    await http().get('/metrics').set('x-internal-key', 'private').expect(200);
    const { config } = await import('../src/config.js');
    expect(config()).toMatchObject({ docs: false, webKey: undefined });
    vi.unstubAllEnvs();
  });

  it('aggregates health', async () => {
    const res = await http().get('/api/health').expect(200);
    expect(res.body.services.catalog.status).toBe('up');
    expect(res.body.services.orders.status).toBe('down');
    expect(res.body.status).toBe('degraded');
  });

  it('degrades the composed home page instead of failing', async () => {
    const res = await http().get('/api/storefront/home').expect(200);
    expect(res.body).toHaveProperty('categories');
  });
});
