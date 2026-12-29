import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createServer, type IncomingMessage } from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config, CONFIG } from './config.js';
import { ServiceRegistry } from './resilience/registry.js';
import { configureGateway } from './setup.js';

function rawUpgrade(
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      const hdrs = Object.entries({
        Host: `127.0.0.1:${port}`,
        Upgrade: 'websocket',
        Connection: 'Upgrade',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version': '13',
        ...headers,
      })
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n');
      socket.write(`GET ${path} HTTP/1.1\r\n${hdrs}\r\n\r\n`);
    });
    let data = '';
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.includes('\r\n\r\n')) {
        socket.destroy();
        resolve(data.split('\r\n')[0] ?? '');
      }
    });
    socket.on('end', () => resolve(data.split('\r\n')[0] ?? ''));
    socket.on('error', reject);
  });
}

describe('Gateway WebSocket upgrade perimeter (SEC-02)', () => {
  let upstream: ReturnType<typeof createServer>;
  let app: INestApplication;
  let gatewayPort = 0;
  let lastUpgradeHeaders: IncomingMessage['headers'] | null = null;
  let lastUpgradeUrl = '';

  beforeAll(async () => {
    upstream = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    upstream.on('upgrade', (req, socket) => {
      lastUpgradeHeaders = req.headers;
      lastUpgradeUrl = req.url ?? '';
      socket.end(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
      );
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upPort = (upstream.address() as net.AddressInfo).port;

    process.env.REDIS_URL = 'disabled';
    process.env.LOG_LEVEL = 'silent';
    process.env.CORS_ORIGINS = 'http://allowed.test';
    process.env.GATEWAY_ENGAGEMENT_URL = `http://127.0.0.1:${upPort}`;
    process.env.INTERNAL_API_KEY = 'test-internal-key';

    const { AppModule } = await import('./app.module.js');
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CONFIG)
      .useValue(config())
      .compile();
    app = mod.createNestApplication();
    const { attachWebsockets } = configureGateway(app);
    await app.listen(0, '127.0.0.1');
    attachWebsockets(app.getHttpServer());
    gatewayPort = (app.getHttpServer().address() as net.AddressInfo).port;

    // Trigger an HTTP request to engagement first (previously caused http-proxy-middleware ws:true hijack).
    const httpRes = await fetch(`http://127.0.0.1:${gatewayPort}/api/notifications`);
    expect(httpRes.status).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => upstream?.close(() => resolve()));
  });

  it('rejects non-realtime, traversal, and internal upgrade paths with 404', async () => {
    expect(await rawUpgrade(gatewayPort, '/api/orders')).toContain('404');
    expect(await rawUpgrade(gatewayPort, '/api/realtime/internal/secret')).toContain('404');
    expect(await rawUpgrade(gatewayPort, '/api/realtime/%69nternal/secret')).toContain('404');
    expect(await rawUpgrade(gatewayPort, '/api/realtime/../users')).toContain('404');
  });

  it('rejects disallowed Origin headers with 403 even after prior HTTP traffic to engagement', async () => {
    const status = await rawUpgrade(gatewayPort, '/api/realtime/socket.io/', {
      Origin: 'https://evil.example',
    });
    expect(status).toContain('403');
  });

  it('strips spoofed x-internal-key and rewrites canonical path for allowed origins', async () => {
    lastUpgradeHeaders = null;
    const status = await rawUpgrade(gatewayPort, '/api//realtime/socket.io/?EIO=4', {
      Origin: 'http://allowed.test',
      'x-internal-key': 'spoofed-key',
    });
    expect(status).toContain('101');
    expect(lastUpgradeUrl).toBe('/realtime/socket.io/?EIO=4');
    expect(lastUpgradeHeaders?.['x-internal-key']).toBeUndefined();
  });

  it('rejects upgrades with 503 when engagement circuit breaker is open', async () => {
    const registry = app.get(ServiceRegistry);
    for (let i = 0; i < 10; i++) registry.breakers.engagement.failure();
    const status = await rawUpgrade(gatewayPort, '/api/realtime/socket.io/', {
      Origin: 'http://allowed.test',
    });
    expect(status).toContain('503');
  });

  it('applies API Content-Security-Policy on encoded /%61pi paths after canonicalization (BUG-03)', async () => {
    const res = await fetch(`http://127.0.0.1:${gatewayPort}/%61pi/notifications`);
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });
});
