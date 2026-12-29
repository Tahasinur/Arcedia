import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { JWT_AUDIENCE, JWT_ISSUER, type ListingType, type Role } from '@arcedia/contracts';

const base = process.env.TEST_DATABASE_URL ?? 'postgres://arcedia:arcedia@localhost:5433';
process.env.TRADES_DATABASE_URL = `${base}/trades_test`;
process.env.TRADES_FILE_STORAGE_DIR = join(tmpdir(), 'arcedia-trades-test-files');
process.env.REDIS_URL ??= process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/9';
process.env.CONSUME_EVENTS = 'false';
process.env.LOG_LEVEL = 'silent';

/** Fake identity (JWKS) and fake orders service on random ports. */
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };

export const BUYER = '0f3a5c1e-1111-4a1b-8c1d-000000000001';
export const STORE = '11111111-1111-4111-8111-111111111111';
const orders = new Map<string, { status: string; body: object }>();

/** Adds an order with one line per listing type, as the orders service would describe it. */
export function addOrder(
  types: ListingType[],
  revisions = 1,
  total = 5000,
  opts: { requireAcceptance?: boolean; license?: 'personal' | 'commercial' } = {},
) {
  const id = randomUUID();
  const body = {
    id,
    number: 5000 + orders.size,
    buyerId: BUYER,
    buyerName: 'Maya Chen',
    buyerEmail: 'maya@example.com',
    currency: 'USD',
    brief: 'A lighthouse keeper with a lantern.',
    sellers: types.map((listingType) => ({
      sellerOrderId: randomUUID(),
      storeId: STORE,
      storeName: 'Pixel Foundry',
      total,
      line: {
        productId: 'p-1',
        title: listingType === 'commission' ? 'Custom character' : 'Tileset',
        image: null,
        quantity: 1,
        listingType,
        deliveryDays: listingType === 'commission' ? 7 : null,
        revisions: listingType === 'commission' ? revisions : null,
        license: opts.license ?? 'commercial',
        requireAcceptance: Boolean(opts.requireAcceptance),
      },
    })),
  };
  orders.set(id, { status: 'paid', body });
  return id;
}
export const setOrderStatus = (id: string, status: string) => (orders.get(id)!.status = status);

const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/jwks.json') return res.end(JSON.stringify({ keys: [jwk] }));
  const order = orders.get(req.url?.split('/internal/orders/')[1] ?? '');
  if (order) return res.end(JSON.stringify({ ...order.body, status: order.status }));
  res.statusCode = 404;
  res.end('{}');
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
process.env.JWKS_URL = `${url}/jwks.json`;
process.env.TRADES_ORDERS_URL = url;

export function token(sub: string, roles: Role[] = ['buyer'], storeId?: string) {
  return new SignJWT({
    email: `${sub.slice(0, 4)}@example.com`,
    name: 'Test Buyer',
    roles,
    ...(storeId && { storeId }),
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setSubject(sub)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setExpirationTime('10m')
    .sign(privateKey);
}

export async function resetDatabase() {
  const admin = new pg.Client({ connectionString: `${base}/postgres` });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS trades_test WITH (FORCE)');
  await admin.query('CREATE DATABASE trades_test');
  await admin.end();
}
