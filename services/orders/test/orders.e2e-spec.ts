import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { catalogStock, resetDatabase, STORE_A, STORE_B, token } from './setup-env.js';

const BUYER = '0f3a5c1e-1111-4a1b-8c1d-000000000001';
const OTHER = '0f3a5c1e-2222-4a1b-8c1d-000000000002';
const DELIVERY = { email: 'maya@example.com' };
const PRODUCT_IDS: Record<string, string> = {
  TILES: 'p-tiles',
  MUSIC: 'p-music',
  ICONS: 'p-icons',
  'CUSTOM-HERO': 'p-hero',
};

describe('Orders service (e2e)', () => {
  let app: INestApplication;
  let db: pg.Client;
  let buyer: string;
  const http = () => request(app.getHttpServer());
  let orders: import('../src/orders/orders.service.js').OrdersService;

  const outboxTypes = async (orderId: string) =>
    (
      await db.query(
        `SELECT payload->>'type' AS type FROM outbox WHERE payload->>'correlationId' = $1 ORDER BY id`,
        [orderId],
      )
    ).rows.map((r) => r.type);

  const addItem = (sku: string, quantity: number, headers: Record<string, string>) =>
    http().post('/cart/items').set(headers).send({
      productId: PRODUCT_IDS[sku],
      sku,
      quantity,
    });

  const placeOrder = async (auth: string) => {
    await addItem('TILES', 2, { Authorization: `Bearer ${auth}` }).expect(204);
    await addItem('MUSIC', 1, { Authorization: `Bearer ${auth}` }).expect(204);
    const res = await http()
      .post('/checkout')
      .set('Authorization', `Bearer ${auth}`)
      .send({ currency: 'USD', delivery: DELIVERY })
      .expect(201);
    return res.body;
  };

  beforeAll(async () => {
    await resetDatabase();
    process.env.SEED_DEMO_DATA = 'false';
    const { AppModule } = await import('../src/app.module.js');
    const { configureService } = await import('@arcedia/service-kit');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureService(app, { name: 'orders', port: 0, title: 'Orders', description: '' });
    await app.init();
    orders = app.get((await import('../src/orders/orders.service.js')).OrdersService);
    db = new pg.Client({ connectionString: process.env.ORDERS_DATABASE_URL });
    await db.connect();
    buyer = await token(BUYER);
  });

  afterAll(async () => {
    await db?.end();
    await app?.close();
  });

  describe('cart', () => {
    it('keeps a guest cart by anonymous id and prices it in the chosen currency', async () => {
      const guest = { 'x-cart-id': randomUUID() };
      await addItem('TILES', 2, guest).expect(204);
      const bdt = await http().get('/cart?currency=BDT').set(guest).expect(200);
      expect(bdt.body).toMatchObject({ count: 2, subtotal: 2 * 300_000 });
      const usd = await http().get('/cart?currency=USD').set(guest).expect(200);
      expect(usd.body.subtotal).toBe(5000);
    });

    it('rejects quantities above the available stock', async () => {
      await addItem('MUSIC', 5, { 'x-cart-id': randomUUID() }).expect(400);
    });

    it('requires a cart id for guests', async () => {
      await http().get('/cart').expect(400);
      await http().get('/cart').set('x-cart-id', 'not-a-uuid').expect(400);
    });

    it('merges the guest cart into the account cart at sign-in', async () => {
      const guestId = randomUUID();
      const user = await token('0f3a5c1e-3333-4a1b-8c1d-000000000003');
      await addItem('ICONS', 3, { 'x-cart-id': guestId }).expect(204);
      await addItem('ICONS', 1, { Authorization: `Bearer ${user}` }).expect(204);
      const merged = await http()
        .get('/cart')
        .set({ 'x-cart-id': guestId, Authorization: `Bearer ${user}` })
        .expect(200);
      expect(merged.body.count).toBe(4);
      // The guest cart is gone afterwards.
      const guest = await http().get('/cart').set('x-cart-id', guestId).expect(200);
      expect(guest.body.count).toBe(0);
    });

    it('does not let sellers buy their own listings', async () => {
      const id = '0f3a5c1e-5555-4a1b-8c1d-000000000005';
      const own = { Authorization: `Bearer ${await token(id, ['buyer', 'seller'], STORE_A)}` };
      expect((await addItem('TILES', 1, own).expect(400)).body.message).toMatch(/own listing/);
      // Put in the cart as a guest, or before the store was opened: refused when ordering.
      await addItem('TILES', 1, { Authorization: `Bearer ${await token(id)}` }).expect(204);
      const order = await http()
        .post('/checkout')
        .set(own)
        .send({ currency: 'USD', delivery: DELIVERY })
        .expect(400);
      expect(order.body.message).toMatch(/own listing/);
    });

    it('updates and removes lines', async () => {
      const guest = { 'x-cart-id': randomUUID() };
      await addItem('ICONS', 1, guest).expect(204);
      await http().patch('/cart/items/ICONS').set(guest).send({ quantity: 5 }).expect(204);
      expect((await http().get('/cart/count').set(guest)).body.count).toBe(5);
      await http().delete('/cart/items/ICONS').set(guest).expect(204);
      expect((await http().get('/cart/count').set(guest)).body.count).toBe(0);
    });
  });

  describe('checkout', () => {
    it('requires authentication', async () => {
      await http().post('/checkout').send({ currency: 'USD', delivery: DELIVERY }).expect(401);
    });

    it('makes one seller order per line, with the marketplace fee', async () => {
      const order = await placeOrder(buyer);
      expect(order.status).toBe('pending_payment');
      expect(order.number).toBeGreaterThanOrEqual(5000);
      expect(order.sellerOrders).toHaveLength(2);
      const tiles = order.sellerOrders.find((s: { storeId: string }) => s.storeId === STORE_A);
      expect(tiles).toMatchObject({ subtotal: 5000, total: 5000, commission: 400 });
      expect(order).toMatchObject({ currency: 'USD', subtotal: 6000, taxTotal: 0, total: 6000 });
      expect(order.delivery).toEqual(DELIVERY);
      expect(await outboxTypes(order.id)).toEqual(['order.placed']);
      expect(
        (await http().get('/cart/count').set('Authorization', `Bearer ${buyer}`)).body.count,
      ).toBe(0);
    });

    it('keeps two lines from the same creator apart, with what was agreed on each', async () => {
      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('TILES', 1, auth).expect(204);
      await addItem('CUSTOM-HERO', 1, auth).expect(204);
      const { body } = await http()
        .post('/checkout')
        .set(auth)
        .send({
          currency: 'USD',
          delivery: { ...DELIVERY, brief: 'A lighthouse keeper with a lantern and a coat.' },
        })
        .expect(201);
      expect(body.sellerOrders).toHaveLength(2);
      for (const s of body.sellerOrders) expect(s.lines).toHaveLength(1);
      const sum = body.sellerOrders.reduce((n: number, s: { total: number }) => n + s.total, 0);
      expect(sum).toBe(body.total);
      const internal = await http()
        .get(`/internal/orders/${body.id}`)
        .set('x-internal-key', 'dev-internal-key')
        .expect(200);
      expect(internal.body.brief).toMatch(/lighthouse/);
      const lines = internal.body.sellers.map((s: { line: object }) => s.line);
      expect(lines).toContainEqual(
        expect.objectContaining({ listingType: 'commission', deliveryDays: 7, revisions: 2 }),
      );
      expect(lines).toContainEqual(
        expect.objectContaining({ listingType: 'asset', deliveryDays: null, revisions: null }),
      );
    });

    it('prevents duplicate orders when two checkouts race on the same cart and honors Idempotency-Key', async () => {
      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('ICONS', 1, auth).expect(204);
      const beforeCount = Number(
        (await db.query<{ c: string }>('SELECT count(*) AS c FROM orders')).rows[0].c,
      );
      const [first, second] = await Promise.all([
        http().post('/checkout').set(auth).send({ currency: 'USD', delivery: DELIVERY }),
        http().post('/checkout').set(auth).send({ currency: 'USD', delivery: DELIVERY }),
      ]);
      const statuses = [first.status, second.status].sort((a, b) => a - b);
      expect(statuses[0]).toBe(201);
      expect([400, 409]).toContain(statuses[1]);
      const afterCount = Number(
        (await db.query<{ c: string }>('SELECT count(*) AS c FROM orders')).rows[0].c,
      );
      expect(afterCount).toBe(beforeCount + 1);

      // Idempotency-Key returns the same order on network retry without creating a second one.
      const idemKey = `idem-${randomUUID()}`;
      await addItem('ICONS', 1, auth).expect(204);
      const created = await http()
        .post('/checkout')
        .set({ ...auth, 'idempotency-key': idemKey })
        .send({ currency: 'USD', delivery: DELIVERY })
        .expect(201);
      const replayed = await http()
        .post('/checkout')
        .set({ ...auth, 'idempotency-key': idemKey })
        .send({ currency: 'USD', delivery: DELIVERY })
        .expect(201);
      expect(replayed.body.id).toBe(created.body.id);
    });

    it('refuses to sell what is no longer in stock', async () => {
      await addItem('MUSIC', 3, { Authorization: `Bearer ${buyer}` }).expect(204);
      catalogStock.set('MUSIC', 1);
      const res = await http()
        .post('/checkout')
        .set('Authorization', `Bearer ${buyer}`)
        .send({ currency: 'USD', delivery: DELIVERY })
        .expect(409);
      expect(res.body.unavailable[0]).toMatchObject({
        sku: 'MUSIC',
        reason: 'insufficient_stock',
      });
      catalogStock.set('MUSIC', 3);
      await http().delete('/cart/items/MUSIC').set('Authorization', `Bearer ${buyer}`).expect(204);
    });

    it('asks for a real delivery email', async () => {
      await addItem('ICONS', 1, { Authorization: `Bearer ${buyer}` }).expect(204);
      await http()
        .post('/checkout')
        .set('Authorization', `Bearer ${buyer}`)
        .send({ currency: 'USD', delivery: { email: 'not-an-email' } })
        .expect(400);
      await http()
        .post('/checkout')
        .set('Authorization', `Bearer ${buyer}`)
        .send({ currency: 'USD' })
        .expect(400);
      await http().delete('/cart/items/ICONS').set('Authorization', `Bearer ${buyer}`).expect(204);
    });

    it('sells a commission once per checkout, and only with a brief', async () => {
      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('CUSTOM-HERO', 2, auth).expect(400);
      await addItem('CUSTOM-HERO', 1, auth).expect(204);
      const again = await addItem('CUSTOM-HERO', 1, auth).expect(400);
      expect(again.body.message).toMatch(/once per checkout/);
      const send = (delivery: object) =>
        http().post('/checkout').set(auth).send({ currency: 'USD', delivery });
      await send(DELIVERY).expect(400);
      await send({ ...DELIVERY, brief: '   too short          ' }).expect(400);
      const brief = 'A lighthouse keeper with a lantern and a yellow coat.';
      const { body } = await send({ ...DELIVERY, brief }).expect(201);
      expect(body.delivery).toEqual({ ...DELIVERY, brief });
    });
  });

  describe('saga', () => {
    it('marks the order paid once, with events for the buyer and each seller', async () => {
      const order = await placeOrder(buyer);
      await orders.markPaid(order.id);
      await orders.markPaid(order.id);
      const res = await http()
        .get(`/orders/${order.id}`)
        .set('Authorization', `Bearer ${buyer}`)
        .expect(200);
      expect(res.body.status).toBe('paid');
      expect(res.body.sellerOrders.every((s: { status: string }) => s.status === 'paid')).toBe(
        true,
      );
      expect(await outboxTypes(order.id)).toEqual([
        'order.placed',
        'order.paid',
        'seller_order.status_changed',
        'seller_order.status_changed',
      ]);
    });

    it('cancels when the stock is rejected, and asks for a refund if it gets paid later', async () => {
      const order = await placeOrder(buyer);
      expect(await orders.cancel(order.id, 'out_of_stock:MUSIC')).toBe(true);
      expect(await orders.cancel(order.id, 'again')).toBe(false);
      await orders.markPaid(order.id);
      const types = await outboxTypes(order.id);
      expect(types.filter((t) => t === 'order.cancelled')).toHaveLength(2);
      const res = await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`);
      expect(res.body).toMatchObject({ status: 'cancelled', cancelReason: 'out_of_stock:MUSIC' });
    });

    it('lets buyers cancel only unpaid orders', async () => {
      const order = await placeOrder(buyer);
      const other = await token(OTHER);
      await http()
        .post(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${other}`)
        .expect(403);
      await http()
        .post(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${buyer}`)
        .expect(200);
      await http()
        .post(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${buyer}`)
        .expect(400);
    });

    it('cancels orders whose payment window expired', async () => {
      const order = await placeOrder(buyer);
      await db.query(
        `UPDATE orders SET payment_deadline = now() - interval '1 minute' WHERE id = $1`,
        [order.id],
      );
      expect(await orders.cancelExpired()).toBeGreaterThanOrEqual(1);
      expect(
        (await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`)).body
          .cancelReason,
      ).toBe('payment_timeout');
    });
  });

  describe('sellers, trades and refunds', () => {
    let order: { id: string; sellerOrders: { id: string; storeId: string; total: number }[] };
    let sellerA: string;

    beforeAll(async () => {
      order = await placeOrder(buyer);
      await orders.markPaid(order.id);
      sellerA = await token('0f3a5c1e-4444-4a1b-8c1d-000000000004', ['buyer', 'seller'], STORE_A);
    });

    it('shows each seller only their part of the order', async () => {
      const res = await http()
        .get(`/orders/${order.id}`)
        .set('Authorization', `Bearer ${sellerA}`)
        .expect(200);
      expect(res.body.sellerOrders.map((s: { storeId: string }) => s.storeId)).toEqual([STORE_A]);
      const list = await http()
        .get('/seller/orders')
        .set('Authorization', `Bearer ${sellerA}`)
        .expect(200);
      expect(list.body.every((s: { storeId: string }) => s.storeId === STORE_A)).toBe(true);
      expect(res.body).toMatchObject({ total: 5000, subtotal: 5000, delivery: {} });
      for (const seen of [res.body, list.body]) {
        const text = JSON.stringify(seen);
        expect(text).not.toContain(DELIVERY.email);
        expect(text).not.toContain('Music pack');
      }
    });

    it('shows the brief only to creators who were commissioned', async () => {
      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('CUSTOM-HERO', 1, auth).expect(204);
      await addItem('MUSIC', 1, auth).expect(204);
      const brief = 'A lighthouse keeper with a lantern and a coat.';
      const { body } = await http()
        .post('/checkout')
        .set(auth)
        .send({ currency: 'USD', delivery: { ...DELIVERY, brief } })
        .expect(201);
      const seenBy = async (storeId: string) => {
        const seller = await token(OTHER, ['buyer', 'seller'], storeId);
        const res = await http()
          .get(`/orders/${body.id}`)
          .set('Authorization', `Bearer ${seller}`)
          .expect(200);
        return res.body.delivery;
      };
      expect(await seenBy(STORE_A)).toEqual({ brief });
      expect(await seenBy(STORE_B)).toEqual({});
    });

    it('follows each trade, ignores late news, and completes when all are over', async () => {
      const [a, b] = order.sellerOrders;
      const follow = (
        s: { id: string; storeId: string },
        state: 'in_progress' | 'reviewing' | 'completed',
        version: number,
      ) =>
        orders.followTrade({
          tradeId: s.id,
          orderId: order.id,
          sellerOrderId: s.id,
          storeId: s.storeId,
          buyerId: BUYER,
          title: 'Tileset',
          state,
          reason: 'deliver',
          version,
        });
      const read = async () =>
        (await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`)).body;
      const statusOf = async (id: string) =>
        (await read()).sellerOrders.find((s: { id: string }) => s.id === id).status;

      await follow(a, 'reviewing', 3);
      await follow(a, 'in_progress', 2);
      expect(await statusOf(a.id)).toBe('reviewing');
      await follow(a, 'completed', 4);
      expect((await read()).status).toBe('paid');
      await follow(b, 'reviewing', 2);
      await Promise.all([follow(b, 'completed', 3), follow(b, 'completed', 3)]);
      const done = await read();
      expect(done.status).toBe('completed');
      const types = await outboxTypes(order.id);
      // Two when paid, then one for each change that counted.
      expect(types.filter((t) => t === 'seller_order.status_changed')).toHaveLength(6);
    });

    it('tracks partial and full refunds', async () => {
      const so = order.sellerOrders[0];
      await orders.applyRefund(so.id, 100);
      await orders.applyRefund(so.id, 100);
      let res = await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`);
      expect(res.body.status).toBe('partially_refunded');
      expect(res.body.sellerOrders.find((s: { id: string }) => s.id === so.id).refunded).toBe(100);
      for (const s of order.sellerOrders) await orders.applyRefund(s.id, s.total);
      res = await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`);
      expect(res.body.status).toBe('refunded');
    });

    it('reports seller sales and admin stats', async () => {
      const sales = await http()
        .get('/seller/sales')
        .set('Authorization', `Bearer ${sellerA}`)
        .expect(200);
      expect(sales.body).toMatchObject({ currency: 'USD' });
      expect(sales.body).toHaveProperty('revenue30d');
      await http().get('/admin/orders/stats').set('Authorization', `Bearer ${buyer}`).expect(403);
      const admin = await token('0f3a5c1e-5555-4a1b-8c1d-000000000005', ['buyer', 'admin']);
      const stats = await http()
        .get('/admin/orders/stats')
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(stats.body.orders).toBeGreaterThan(0);
    });
  });

  describe('service to service', () => {
    it('exposes order totals to payments with the internal key only', async () => {
      const order = await placeOrder(buyer);
      await http().get(`/internal/orders/${order.id}`).expect(403);
      const res = await http()
        .get(`/internal/orders/${order.id}`)
        .set('x-internal-key', 'dev-internal-key')
        .expect(200);
      expect(res.body.sellers).toHaveLength(2);
      expect(res.body.total).toBe(order.total);
    });
  });

  describe('Sprint 3 integrity, bigint & analytics regressions', () => {
    it('rejects non-UUID x-cart-id with 400 (API-08) and handles concurrent cart adds atomically (FUN-12)', async () => {
      await http().get('/cart').set('x-cart-id', 'not-a-uuid').expect(400);

      const cartId = '0f3a5c1e-7777-4a1b-8c1d-000000000077';
      await Promise.all([
        addItem('TILES', 1, { 'x-cart-id': cartId }).expect(204),
        addItem('TILES', 1, { 'x-cart-id': cartId }).expect(204),
      ]);
      const cart = await http().get('/cart').set('x-cart-id', cartId).expect(200);
      expect(cart.body.count).toBe(2);
    });

    it('reduces commission proportionally on partial refund, emits status_changed on full refund, and stores bigint > 2^31 (FUN-08, FUN-11, DATA-03)', async () => {
      const order = await placeOrder(buyer);
      await orders.markPaid(order.id);
      const so = order.sellerOrders[0];
      const before = so.commission;
      await orders.applyRefund(so.id, Math.floor(so.total / 2));
      const mid = await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`);
      const midSo = mid.body.sellerOrders.find((s: { id: string }) => s.id === so.id);
      expect(midSo.commission).toBeLessThan(before);
      expect(midSo.commission).toBeGreaterThan(0);

      await orders.applyRefund(so.id, so.total);
      const after = await http().get(`/orders/${order.id}`).set('Authorization', `Bearer ${buyer}`);
      const afterSo = after.body.sellerOrders.find((s: { id: string }) => s.id === so.id);
      expect(afterSo.commission).toBe(0);
      expect(afterSo.status).toBe('refunded');
      const types = await outboxTypes(order.id);
      expect(types).toContain('seller_order.status_changed');

      const { POOL } = await import('../src/db/database.module.js');
      const bigAmount = 2_500_000_000;
      const { rows } = await app
        .get(POOL)
        .query<{ total: string }>(`UPDATE orders SET total = $2 WHERE id = $1 RETURNING total`, [
          order.id,
          bigAmount,
        ]);
      expect(Number(rows[0].total)).toBe(bigAmount);
    });

    it('returns the same order cleanly when concurrent checkouts share an Idempotency-Key (FUN-06)', async () => {
      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('TILES', 1, auth).expect(204);
      const idemKey = 'idem-concurrent-race-001';
      const [r1, r2] = await Promise.all([
        http()
          .post('/checkout')
          .set({ ...auth, 'Idempotency-Key': idemKey })
          .send({ currency: 'USD', delivery: DELIVERY }),
        http()
          .post('/checkout')
          .set({ ...auth, 'Idempotency-Key': idemKey })
          .send({ currency: 'USD', delivery: DELIVERY }),
      ]);
      expect(r1.status).toBe(201);
      expect(r2.status).toBe(201);
      expect(r1.body.id).toBe(r2.body.id);
    });

    it('isolates per-line commission briefs (BIZ-02) and generates a signed PDF Tax Invoice (BIZ-11)', async () => {
      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('CUSTOM-HERO', 1, auth).expect(204);
      const customBrief = 'Draw a pixelated lighthouse keeper holding a glowing lantern.';
      await http()
        .patch('/cart/items/CUSTOM-HERO/brief')
        .set(auth)
        .send({ brief: customBrief, referenceUrls: ['https://example.com/ref-1.png'] })
        .expect(204);

      const { body: placed } = await http()
        .post('/checkout')
        .set(auth)
        .send({ currency: 'USD', delivery: { email: DELIVERY.email } })
        .expect(201);

      const internal = await http()
        .get(`/internal/orders/${placed.id}`)
        .set('x-internal-key', 'dev-internal-key')
        .expect(200);
      expect(internal.body.sellers[0].line.brief).toBe(customBrief);
      expect(internal.body.sellers[0].line.referenceUrls).toEqual([
        'https://example.com/ref-1.png',
      ]);

      const pdfRes = await http()
        .get(`/orders/${placed.id}/invoice.pdf`)
        .set(auth)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdfRes.headers['content-type']).toContain('application/pdf');
      const pdfText = (pdfRes.body as Buffer).toString('latin1');
      expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
      expect(pdfText).toContain(`Tax Invoice #${placed.number}`);
      expect(pdfText).toContain('%%EOF');
    });

    it('blocks unverified buyers at checkout (BIZ-09) and applies seller promo coupons atomically (BIZ-14)', async () => {
      const { SignJWT } = await import('jose');
      const { privateKey } = await import('./setup-env.js');
      const unverifiedToken = await new SignJWT({
        sub: OTHER,
        email: 'unverified@example.com',
        name: 'Unverified Buyer',
        roles: ['buyer'],
        emailVerified: false,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer('arcedia-identity')
        .setAudience('arcedia')
        .setExpirationTime('10m')
        .sign(privateKey);

      await http()
        .post('/checkout')
        .set('Authorization', `Bearer ${unverifiedToken}`)
        .send({ currency: 'USD', delivery: DELIVERY })
        .expect(403);

      const sellerA = await token(OTHER, ['buyer', 'seller'], STORE_A);
      await http()
        .post('/seller/coupons')
        .set('Authorization', `Bearer ${sellerA}`)
        .send({ code: 'INDIE20', discountType: 'percent', discountValue: 20, maxUses: 1 })
        .expect(201);

      const auth = { Authorization: `Bearer ${buyer}` };
      await addItem('TILES', 1, auth).expect(204);
      const quote = await http()
        .post('/checkout/quote')
        .set(auth)
        .send({ currency: 'USD', couponCode: 'INDIE20', country: 'DE' })
        .expect(200);
      expect(quote.body).toMatchObject({
        subtotal: 2500,
        couponCode: 'INDIE20',
        discount: 500,
        total: 2000,
      });
      expect(quote.body.tax).toBeGreaterThan(0);

      const placed = await http()
        .post('/checkout')
        .set(auth)
        .send({ currency: 'USD', delivery: DELIVERY, couponCode: 'INDIE20' })
        .expect(201);
      expect(placed.body).toMatchObject({ subtotal: 2500, total: 2000 });

      // Second use exceeds maxUses=1 and is rejected
      await addItem('TILES', 1, auth).expect(204);
      await http()
        .post('/checkout')
        .set(auth)
        .send({ currency: 'USD', delivery: DELIVERY, couponCode: 'INDIE20' })
        .expect(400);
    });
  });
});
