import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { JWT_AUDIENCE, JWT_ISSUER, type Role } from '@arcedia/contracts';

const base = process.env.TEST_DATABASE_URL ?? 'postgres://arcedia:arcedia@localhost:5433';
process.env.ORDERS_DATABASE_URL = `${base}/orders_test`;
process.env.REDIS_URL ??= process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/11';
process.env.CONSUME_EVENTS = 'false';
process.env.LOG_LEVEL = 'silent';

/** Fake identity (JWKS) and fake catalog (prices, stock, FX) on random ports. */
const keyPair = await generateKeyPair('RS256');
export const privateKey = keyPair.privateKey;
const { publicKey } = keyPair;
const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };

export const catalogStock = new Map<string, number>([
  ['TILES', 10],
  ['MUSIC', 3],
  ['ICONS', 50],
  ['CUSTOM-HERO', 2],
]);
const PRODUCTS: Record<
  string,
  {
    productId: string;
    title: string;
    storeId: string;
    storeName: string;
    category: string;
    priceUsd: number;
    commission?: boolean;
  }
> = {
  TILES: {
    productId: 'p-tiles',
    title: 'Tileset',
    storeId: '11111111-1111-4111-8111-111111111111',
    storeName: 'Pixel Foundry',
    category: 'art-2d',
    priceUsd: 2500,
  },
  MUSIC: {
    productId: 'p-music',
    title: 'Music pack',
    storeId: '22222222-2222-4222-8222-222222222222',
    storeName: 'Chiptune Harbor',
    category: 'audio',
    priceUsd: 1000,
  },
  ICONS: {
    productId: 'p-icons',
    title: 'Icon pack',
    storeId: '22222222-2222-4222-8222-222222222222',
    storeName: 'Chiptune Harbor',
    category: 'art-2d',
    priceUsd: 300,
  },
  'CUSTOM-HERO': {
    productId: 'p-hero',
    title: 'Custom character',
    storeId: '11111111-1111-4111-8111-111111111111',
    storeName: 'Pixel Foundry',
    category: 'characters',
    priceUsd: 8500,
    commission: true,
  },
};

const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/jwks.json') return res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url === '/currency/rates')
      return res.end(JSON.stringify({ rates: { USD: 1, BDT: 120 } }));
    if (req.url === '/internal/quote') {
      const { items } = JSON.parse(body) as {
        items: { productId: string; sku: string; quantity: number }[];
      };
      return res.end(
        JSON.stringify(
          items.map((i) => {
            const p = PRODUCTS[i.sku];
            if (!p) return { ...i, available: false, reason: 'not_found' };
            const stock = catalogStock.get(i.sku) ?? 0;
            const reason =
              p.commission && i.quantity > 1
                ? 'one_per_order'
                : stock < i.quantity
                  ? 'insufficient_stock'
                  : null;
            return {
              ...i,
              available: reason === null,
              reason,
              listingType: p.commission ? 'commission' : 'asset',
              deliveryDays: p.commission ? 7 : null,
              revisions: p.commission ? 2 : null,
              stock,
              title: p.title,
              image: null,
              options: {},
              storeId: p.storeId,
              storeName: p.storeName,
              category: p.category,
              unitPriceUsd: p.priceUsd,
            };
          }),
        ),
      );
    }
    res.statusCode = 404;
    res.end('{}');
  });
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
process.env.JWKS_URL = `${url}/jwks.json`;
process.env.ORDERS_CATALOG_URL = url;

export const STORE_A = PRODUCTS['TILES'].storeId;
export const STORE_B = PRODUCTS['MUSIC'].storeId;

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
  await admin.query('DROP DATABASE IF EXISTS orders_test WITH (FORCE)');
  await admin.query('CREATE DATABASE orders_test');
  await admin.end();
}
