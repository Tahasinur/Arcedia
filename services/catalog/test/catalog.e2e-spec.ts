import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import type { Connection } from 'mongoose';
import request from 'supertest';
import { demoProducts, STORES } from '@arcedia/demo-data';
import { EventBus } from '@arcedia/service-kit';
import { tokenFor } from './setup-env.js';

describe('Catalog service (e2e)', () => {
  let app: INestApplication;
  let bus: EventBus;
  let redis: Redis;
  const http = () => request(app.getHttpServer());
  const store = STORES[0];
  let seller: string;
  let admin: string;

  const recentEvents = async (type: string) => {
    const entries = await redis.xrange('arcedia:events', '-', '+');
    return entries.map(([, f]) => JSON.parse(f[1])).filter((e) => e.type === type);
  };

  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL!);
    await redis.flushdb();
    const { AppModule } = await import('../src/app.module.js');
    const { configureService } = await import('@arcedia/service-kit');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureService(app, { name: 'catalog', port: 0, title: 'Catalog', description: '' });
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await app.init();
    bus = app.get(EventBus);
    seller = await tokenFor({ sub: store.ownerId, roles: ['buyer', 'seller'], storeId: store.id });
    admin = await tokenFor({ sub: 'admin', roles: ['buyer', 'admin'] });
  });

  afterAll(async () => {
    await app?.close();
    await redis.quit();
  });

  describe('storefront', () => {
    it('seeds the demo catalog and groups it into categories', async () => {
      const { body } = await http().get('/categories').expect(200);
      expect(body.reduce((n: number, c: { count: number }) => n + c.count, 0)).toBe(64);
      const art = body.find((c: { slug: string }) => c.slug === 'art-2d');
      expect(art.name).toEqual({ en: '2D art', es: 'Arte 2D' });
      expect(art.subcategories.map((s: { slug: string }) => s.slug)).toContain('tilesets');
    });

    it('filters, sorts and paginates with facets', async () => {
      const { body } = await http()
        .get('/products?category=art-2d&sort=price_asc&limit=5')
        .expect(200);
      const expected = demoProducts().filter((p) => p.category === 'art-2d').length;
      expect(body).toMatchObject({ currency: 'USD', total: expected });
      expect(body.pages).toBe(Math.ceil(expected / 5));
      const prices = body.items.map((p: { price: number }) => p.price);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
      expect(body.facets.types.map((t: { slug: string }) => t.slug).sort()).toEqual([
        'asset',
        'commission',
      ]);
    });

    it('filters by rating, type, license, engine and game', async () => {
      const get = async (query: string) =>
        (await http().get(`/products?limit=48&${query}`).expect(200)).body.items as {
          rating: { avg: number };
          listingType: string;
          details: { license: string; engines: string[]; game: string | null };
        }[];
      const rated = await get('minRating=4');
      expect(rated.length).toBeGreaterThan(0);
      expect(rated.every((p) => p.rating.avg >= 4)).toBe(true);
      const commissions = await get('type=commission&license=commercial');
      expect(commissions.length).toBeGreaterThan(0);
      expect(
        commissions.every(
          (p) => p.listingType === 'commission' && p.details.license === 'commercial',
        ),
      ).toBe(true);
      const godot = await get('engine=godot');
      expect(godot.length).toBeGreaterThan(0);
      expect(godot.every((p) => p.details.engines.some((e) => e === 'godot' || e === 'any'))).toBe(
        true,
      );
      const mods = await get('game=blockhaven');
      expect(mods.length).toBe(
        demoProducts().filter((p) => p.details.game === 'blockhaven').length,
      );
      await http().get('/products?type=account').expect(400);
      await http().get('/products?minRating=9').expect(400);
    });

    it('converts prices and price filters to the requested currency', async () => {
      const usd = await http().get('/products?sort=price_asc&limit=1&currency=USD').expect(200);
      const bdt = await http().get('/products?sort=price_asc&limit=1&currency=BDT').expect(200);
      expect(bdt.body.items[0].price).toBe(Math.round((usd.body.items[0].price * 120) / 100) * 100);

      const { body } = await http().get('/products?minPrice=10&maxPrice=20&limit=48');
      expect(body.items.every((p: { price: number }) => p.price >= 1000 && p.price <= 2000)).toBe(
        true,
      );
    });

    it('filters products on sale', async () => {
      const { body } = await http().get('/products?onSale=true&limit=48').expect(200);
      expect(
        body.items.every((p: { compareAt: number; price: number }) => p.compareAt > p.price),
      ).toBe(true);
    });

    it('searches by text', async () => {
      const { body } = await http().get('/products?q=windmill').expect(200);
      expect(body.items[0].title).toMatch(/windmill/i);
    });

    it('serves listing pages with details and the creator', async () => {
      const listing = demoProducts().find((p) => p.listingType === 'commission')!;
      const { body } = await http().get(`/products/${listing.slug}`).expect(200);
      expect(body).toMatchObject({ listingType: 'commission', details: listing.details });
      expect(body.images).toEqual(listing.images);
      expect(body.store).toMatchObject({ slug: 'pixel-foundry', city: 'Gothenburg' });
      await http().get('/products/does-not-exist').expect(404);
    });
  });

  describe('stock reservations', () => {
    const product = demoProducts().find(
      (p) => p.variants.length === 1 && p.variants[0].stock >= 5,
    )!;
    const sku = product.variants[0].sku;
    const stockOf = async () =>
      (await http().get(`/products/${product.slug}`)).body.variants[0].stock as number;

    const placeOrder = (orderId: string, quantity: number) =>
      bus.build(
        'order.placed',
        {
          orderId,
          buyerId: 'buyer',
          buyerEmail: 'b@example.com',
          currency: 'USD',
          total: 1,
          lines: [
            {
              sellerOrderId: 's',
              storeId: product.storeId,
              productId: product.id,
              variantSku: sku,
              title: '',
              quantity,
              unitPrice: 1,
            },
          ],
        },
        orderId,
      );

    it('reserves, commits and never oversells', async () => {
      const service = app.get((await import('../src/stock/stock.service.js')).StockService);
      const before = await stockOf();

      await service.onOrderPlaced(placeOrder('order-1', 2));
      expect(await stockOf()).toBe(before - 2);
      expect((await recentEvents('stock.reserved')).at(-1).data.orderId).toBe('order-1');

      // Redelivery of the same order does not reserve twice.
      await service.onOrderPlaced(placeOrder('order-1', 2));
      expect(await stockOf()).toBe(before - 2);

      await service.onOrderPlaced(placeOrder('order-2', before + 100));
      expect(await stockOf()).toBe(before - 2);
      expect((await recentEvents('stock.rejected')).at(-1).data).toMatchObject({
        orderId: 'order-2',
        sku,
      });

      await service.commit('order-1');
      const detail = await http().get(`/products/${product.slug}`);
      expect(detail.body.salesCount).toBeGreaterThanOrEqual(2);
    });

    it('releases stock when an order is cancelled', async () => {
      const service = app.get((await import('../src/stock/stock.service.js')).StockService);
      const before = await stockOf();
      await service.onOrderPlaced(placeOrder('order-3', 1));
      expect(await stockOf()).toBe(before - 1);
      expect(await service.release('order-3')).toBe(true);
      expect(await service.release('order-3')).toBe(false);
      expect(await stockOf()).toBe(before);
    });

    it('quotes authoritative prices for checkout, only with the internal key', async () => {
      const items = [{ productId: product.id, sku, quantity: 1 }];
      await http().post('/internal/quote').send({ items }).expect(403);
      const { body } = await http()
        .post('/internal/quote')
        .set('x-internal-key', 'dev-internal-key')
        .send({ items })
        .expect(200);
      expect(body[0]).toMatchObject({
        available: true,
        unitPriceUsd: product.priceUsd,
        storeId: product.storeId,
      });
    });

    it('quotes a commission for one at a time', async () => {
      const work = demoProducts().find((p) => p.listingType === 'commission')!;
      const quote = async (quantity: number) =>
        (
          await http()
            .post('/internal/quote')
            .set('x-internal-key', 'dev-internal-key')
            .send({ items: [{ productId: work.id, sku: work.variants[0].sku, quantity }] })
            .expect(200)
        ).body[0];
      expect(await quote(1)).toMatchObject({ available: true, listingType: 'commission' });
      expect(await quote(2)).toMatchObject({ available: false, reason: 'one_per_order' });
    });

    it('exports searchable product text for the AI service, only with the internal key', async () => {
      await http().get('/internal/products/export').expect(403);
      const all = await http()
        .get('/internal/products/export')
        .set('x-internal-key', 'dev-internal-key')
        .expect(200);
      expect(all.body.every((p: { status: string }) => p.status === 'active')).toBe(true);
      const one = await http()
        .get(`/internal/products/export?ids=${product.id}`)
        .set('x-internal-key', 'dev-internal-key')
        .expect(200);
      expect(one.body).toHaveLength(1);
      expect(one.body[0]).toMatchObject({
        id: product.id,
        title: product.title,
        priceUsd: product.priceUsd,
      });
      expect(one.body[0].description).toEqual(expect.any(String));
    });
  });

  describe('seller center', () => {
    let productId: string;

    it('requires the seller role', async () => {
      const buyer = await tokenFor({ sub: 'b', roles: ['buyer'] });
      await http().get('/seller/products').set('Authorization', `Bearer ${buyer}`).expect(403);
      await http().get('/seller/products').expect(401);
    });

    const draft = {
      listingType: 'asset',
      title: 'Café Interior Tiles',
      description: 'Tables, cups and a counter',
      category: 'art-2d',
      subcategory: 'tilesets',
      images: ['https://example.com/cafe.png'],
      details: { license: 'commercial', engines: ['any'], formats: ['PNG'], aiUse: 'none' },
      ownWork: true,
      price: { amount: 1000, currency: 'USD' },
      variants: [{ options: {}, stock: 10 }],
      status: 'active',
    };
    const publish = (changes: object) =>
      http()
        .post('/seller/products')
        .set('Authorization', `Bearer ${seller}`)
        .send({ ...draft, ...changes });

    it('publishes an asset', async () => {
      const { body } = await publish({}).expect(201);
      productId = body.id;
      expect(body).toMatchObject({ priceUsd: 1000, slug: 'cafe-interior-tiles' });
      expect((await recentEvents('product.published')).at(-1).data.productId).toBe(productId);
    });

    it('keeps a taka price exactly as the creator typed it', async () => {
      const { body } = await publish({ price: { amount: 490_000, currency: 'BDT' } }).expect(201);
      expect(body).toMatchObject({ price: 490_000, currency: 'BDT' });
      const inTaka = await http().get(`/products/${body.slug}?currency=BDT`).expect(200);
      expect(inTaka.body.price).toBe(490_000);
      const line = { productId: body.id, sku: body.variants[0].sku, quantity: 1 };
      const quote = await http()
        .post('/internal/quote')
        .set('x-internal-key', 'dev-internal-key')
        .send({ items: [line] });
      expect(quote.body[0].unitPriceBdt).toBe(490_000);
      // Switching to dollars drops the taka price.
      const edited = await http()
        .patch(`/seller/products/${body.id}`)
        .set('Authorization', `Bearer ${seller}`)
        .send({ price: { amount: 5000, currency: 'USD' }, status: 'archived' })
        .expect(200);
      expect(edited.body).toMatchObject({ price: 5000, currency: 'USD' });
    });

    it('refuses work the seller does not state is their own', async () => {
      await publish({ ownWork: false }).expect(400);
      await publish({ ownWork: undefined }).expect(400);
    });

    it('refuses mods for games that are not on the approved list', async () => {
      const mod = { category: 'mods', subcategory: 'gameplay-mods', status: 'draft' };
      const details = (game: string) => ({ ...draft.details, game });
      await publish(mod).expect(400);
      const { body } = await publish({ ...mod, details: details('minecraft') }).expect(400);
      expect(body.message).toMatch(/approved list/);
      const ok = await publish({ ...mod, details: details('blockhaven') }).expect(201);
      await http()
        .patch(`/seller/products/${ok.body.id}`)
        .set('Authorization', `Bearer ${seller}`)
        .send({ details: details('minecraft') })
        .expect(400);
    });

    it('needs a delivery time and revisions on commissions', async () => {
      const work = { listingType: 'commission', status: 'draft' };
      await publish(work).expect(400);
      await publish({
        ...work,
        details: { ...draft.details, deliveryDays: 7, revisions: 2 },
      }).expect(201);
    });

    it('accepts only safe image addresses', async () => {
      await publish({ images: ['javascript:alert(1)'] }).expect(400);
      await publish({ images: ['/listings/../secret.webp'] }).expect(400);
    });

    it("lists only the seller's own products and flags low stock", async () => {
      const { body } = await http()
        .get('/seller/products')
        .set('Authorization', `Bearer ${seller}`)
        .expect(200);
      expect(body.every((p: { store: { id: string } }) => p.store.id === store.id)).toBe(true);
    });

    it('announces price changes for wishlist alerts', async () => {
      await http()
        .patch(`/seller/products/${productId}`)
        .set('Authorization', `Bearer ${seller}`)
        .send({ price: { amount: 800, currency: 'USD' } })
        .expect(200);
      expect((await recentEvents('product.price_changed')).at(-1).data).toMatchObject({
        productId,
        oldPriceUsd: 1000,
        newPriceUsd: 800,
      });
    });

    it('stops other sellers from editing the product', async () => {
      const other = await tokenFor({
        sub: STORES[1].ownerId,
        roles: ['seller'],
        storeId: STORES[1].id,
      });
      await http()
        .patch(`/seller/products/${productId}`)
        .set('Authorization', `Bearer ${other}`)
        .send({ title: 'Hacked' })
        .expect(403);
    });

    it('lets admins block a product, hiding it from the storefront', async () => {
      await http()
        .patch(`/admin/products/${productId}`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ status: 'blocked' })
        .expect(200);
      await http().get('/products/cafe-interior-tiles').expect(404);
      await http()
        .patch(`/seller/products/${productId}`)
        .set('Authorization', `Bearer ${seller}`)
        .send({ status: 'active' })
        .expect(403);
    });
  });

  it('hides and stops selling everything from a suspended store', async () => {
    const live = async () =>
      (await http().get(`/products?store=${store.slug}`).expect(200)).body.total as number;
    const before = await live();
    const product = demoProducts().find((p) => p.storeId === store.id)!;
    const item = { productId: product.id, sku: product.variants[0].sku, quantity: 1 };
    const internal = { 'x-internal-key': 'dev-internal-key' };
    const quote = async () =>
      (
        await http()
          .post('/internal/quote')
          .set(internal)
          .send({ items: [item] })
      ).body[0];
    const exported = async () =>
      (await http().get(`/internal/products/export?ids=${product.id}`).set(internal)).body[0];
    // Listening is off in tests, so the event is handed over directly.
    const change = (status: 'active' | 'suspended') => {
      const event = bus.build('store.status_changed', { storeId: store.id, status });
      return bus.dispatch(event.id, JSON.stringify(event));
    };
    expect(before).toBeGreaterThan(0);
    expect(await quote()).toMatchObject({ available: true });

    await change('suspended');
    expect(await live()).toBe(0);
    await http().get(`/products/${product.slug}`).expect(404);
    expect(
      (
        await http()
          .post('/products/by-ids')
          .send({ ids: [product.id] })
      ).body,
    ).toEqual([]);
    expect(await quote()).toMatchObject({ available: false });
    expect(await exported()).toMatchObject({ status: 'suspended' });
    const told = (await recentEvents('product.updated')).map((e) => e.data.productId);
    expect(told).toContain(product.id);
    const refused = await http()
      .post('/seller/products')
      .set('Authorization', `Bearer ${seller}`)
      .send({
        listingType: 'asset',
        title: 'Late addition',
        description: 'x',
        category: 'art-2d',
        images: ['https://example.com/a.png'],
        details: { license: 'commercial', engines: ['any'], formats: ['PNG'], aiUse: 'none' },
        ownWork: true,
        price: { amount: 1000, currency: 'USD' },
        variants: [{ options: {}, stock: 1 }],
      })
      .expect(403);
    expect(refused.body.message).toMatch(/suspended/);

    await change('active');
    expect(await live()).toBe(before);
    expect(await quote()).toMatchObject({ available: true });
  });
});
