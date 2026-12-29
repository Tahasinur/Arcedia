import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { splitTax, TAX_RATE, type Delivery } from '@arcedia/contracts';
import { demoOrders, STORES } from '@arcedia/demo-data';
import { CONFIG, type OrdersConfig } from '../config.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import { orders } from '../db/schema.js';

/** BDT per USD on the demo orders. */
const DEMO_RATE = 122;

/**
 * Loads 80 historical orders (deterministic, shared with payments and trades through
 * packages/demo-data) so dashboards and reviews have data. No events are published: the
 * other services seed their own side of the same history.
 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: OrdersConfig,
  ) {}

  async onApplicationBootstrap() {
    if (this.config.seed) await this.seed();
  }

  async seed() {
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(orders);
    if (n > 0) return;
    const stores = new Map(STORES.map((s) => [s.id, s.name]));
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('seed:orders'))");
      const { rows: existing } = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM orders',
      );
      if (existing[0].n > 0) {
        await client.query('COMMIT');
        return;
      }
      for (const o of demoOrders()) {
        const priced = o.lines.map((l) => {
          const total = l.unitPriceUsd * l.quantity;
          return { ...l, total, tax: splitTax(total, TAX_RATE).tax };
        });
        const subtotal = priced.reduce((n, l) => n + l.total, 0);
        const tax = priced.reduce((n, l) => n + l.tax, 0);
        const delivery: Delivery = { email: o.buyerEmail, ...(o.brief && { brief: o.brief }) };
        await client.query(
          `INSERT INTO orders (id, number, buyer_id, buyer_email, buyer_name, currency, fx_rate, subtotal, tax_total, total, status, shipping_address, payment_deadline, paid_at, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'USD',$6,$7,$8,$9,$10,$11,$12,$12,$12,$12)`,
          [
            o.id,
            o.number,
            o.buyerId,
            o.buyerEmail,
            o.buyerName,
            DEMO_RATE,
            subtotal,
            tax,
            subtotal,
            o.status,
            JSON.stringify(delivery),
            o.createdAt,
          ],
        );
        for (const l of priced) {
          await client.query(
            `INSERT INTO seller_orders (id, order_id, store_id, store_name, status, subtotal, tax, total, commission, refunded, trade_version, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$6,$8,$9,1,$10)`,
            [
              l.sellerOrderId,
              o.id,
              l.storeId,
              stores.get(l.storeId) ?? 'Store',
              l.state,
              l.total,
              l.tax,
              Math.round(l.total * this.config.commissionRate),
              l.state === 'refunded' ? l.total : 0,
              o.createdAt,
            ],
          );
          await client.query(
            `INSERT INTO order_lines (order_id, seller_order_id, product_id, sku, title, image, options, quantity, unit_price, tax_rate, total, listing_type, delivery_days, revisions, brief, license, asset_version)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
            [
              o.id,
              l.sellerOrderId,
              l.productId,
              l.sku,
              l.title,
              l.image,
              JSON.stringify(l.options),
              l.quantity,
              l.unitPriceUsd,
              TAX_RATE,
              l.total,
              l.listingType,
              l.deliveryDays,
              l.revisions,
              l.listingType === 'commission' ? (o.brief ?? null) : null,
              l.unitPriceUsd >= 2500 ? 'commercial' : 'personal',
              '1.2.0',
            ],
          );
        }
        await client.query(
          `INSERT INTO status_history (order_id, status, note, at) VALUES ($1,'paid','Payment captured',$2)`,
          [o.id, o.createdAt],
        );
        if (o.status !== 'paid')
          await client.query(
            `INSERT INTO status_history (order_id, status, note, at) VALUES ($1,$2,null,$3)`,
            [o.id, o.status, o.createdAt],
          );
      }
      await client.query("SELECT setval('order_number', 5000)");
      // Seed active promo coupons so checkout discount flow works live out-of-the-box.
      const demoCoupons = [
        ['WELCOME15', null, 'percent', 15, 1000, 500, 14],
        ['DEMO20', null, 'percent', 20, 0, null, 4],
        ['INDIE10', STORES[0].id, 'percent', 10, 500, 200, 6],
        ['LAUNCH5', STORES[1].id, 'fixed_usd', 500, 1500, 100, 3],
      ] as const;
      for (const [
        code,
        storeId,
        discountType,
        discountValue,
        minOrderUsd,
        maxUses,
        usedCount,
      ] of demoCoupons) {
        await client.query(
          `INSERT INTO coupons (code, store_id, discount_type, discount_value, min_order_usd, max_uses, used_count, active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true)
           ON CONFLICT DO NOTHING`,
          [code, storeId, discountType, discountValue, minOrderUsd, maxUses, usedCount],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    this.logger.log('demo order history loaded: 80 orders');
  }
}
