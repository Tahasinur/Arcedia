import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { MIN_BRIEF_LENGTH, splitTax, type Currency, type Delivery } from '@arcedia/contracts';
import { EventBus, type AuthUser } from '@arcedia/service-kit';
import { CartService, OWN_LISTING } from '../cart/cart.service.js';
import { CatalogClient } from '../clients/catalog.client.js';
import { CONFIG, type OrdersConfig } from '../config.js';
import { POOL } from '../db/database.module.js';
import { stage } from '../orders/order-events.js';
import { OrdersService } from '../orders/orders.service.js';
import { priceLines } from './pricing.js';

@Injectable()
export class CheckoutService {
  constructor(
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: OrdersConfig,
    private readonly carts: CartService,
    private readonly catalog: CatalogClient,
    private readonly orders: OrdersService,
    private readonly bus: EventBus,
  ) {}

  /** The buyer's cart, priced in the chosen currency and grouped by creator. */
  async quote(user: AuthUser, currency: Currency, guestCartId?: string) {
    const cartId = await this.carts.resolve({ userId: user.sub, guestCartId });
    const items = await this.carts.items(cartId);
    if (items.length === 0) throw new BadRequestException('Your cart is empty');
    const [quote, rate] = await Promise.all([this.catalog.quote(items), this.catalog.usdToBdt()]);
    const priced = priceLines(quote, currency, rate);
    const byKey = new Map(items.map((i) => [`${i.productId}:${i.sku}`, i]));
    return {
      cartId,
      currency,
      rate,
      stores: priced.stores.map((s) => ({
        ...s,
        total: s.subtotal,
        lines: s.lines.map((l) => {
          const ci = byKey.get(`${l.productId}:${l.sku}`);
          return { ...l, brief: ci?.brief ?? null, referenceUrls: ci?.referenceUrls ?? [] };
        }),
      })),
      unavailable: priced.unavailable,
      needsBrief: priced.needsBrief,
      subtotal: priced.subtotal,
      tax: priced.tax,
      total: priced.subtotal,
    };
  }

  /**
   * Places the order: one transaction writes the order, one seller order per line, the lines,
   * the history and the `order.placed` event (outbox). Stock is reserved asynchronously by
   * the catalog; payment starts right after.
   */
  async place(
    user: AuthUser,
    currency: Currency,
    delivery: Delivery,
    guestCartId?: string,
    idempotencyKey?: string,
  ) {
    const idemKey = idempotencyKey?.trim().slice(0, 128) || null;
    const findExistingOrder = async (q: { query: pg.Pool['query'] } = this.pool) => {
      if (!idemKey) return null;
      const existing = await q.query<{ id: string }>(
        'SELECT id FROM orders WHERE buyer_id = $1 AND idempotency_key = $2',
        [user.sub, idemKey],
      );
      return existing.rows[0]?.id ?? null;
    };
    const existingId = await findExistingOrder();
    if (existingId) return this.orders.detail(existingId, user);
    let quote: Awaited<ReturnType<CheckoutService['quote']>>;
    try {
      quote = await this.quote(user, currency, guestCartId);
    } catch (error) {
      if (idemKey && error instanceof BadRequestException) {
        const winnerId = await findExistingOrder();
        if (winnerId) return this.orders.detail(winnerId, user);
      }
      throw error;
    }
    if (quote.unavailable.length > 0) {
      throw new ConflictException({
        message: 'Some items are no longer available',
        unavailable: quote.unavailable,
      });
    }
    if (user.storeId && quote.stores.some((s) => s.storeId === user.storeId))
      throw new BadRequestException(OWN_LISTING);
    if (quote.needsBrief) {
      const missingBrief = quote.stores.some((s) =>
        s.lines.some(
          (l) =>
            l.listingType === 'commission' &&
            Math.max(l.brief?.trim().length ?? 0, delivery.brief?.trim().length ?? 0) <
              MIN_BRIEF_LENGTH,
        ),
      );
      if (missingBrief) {
        throw new BadRequestException(
          `Describe what you want made in at least ${MIN_BRIEF_LENGTH} characters`,
        );
      }
    }
    const client = await this.pool.connect();
    let orderId: string;
    try {
      await client.query('BEGIN');
      if (idemKey) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          `checkout:${user.sub}:${idemKey}`,
        ]);
        const winnerId = await findExistingOrder(client);
        if (winnerId) {
          await client.query('COMMIT');
          return this.orders.detail(winnerId, user);
        }
      }
      // Serialize concurrent checkouts on the same cart and atomically consume its items.
      await client.query('SELECT id FROM carts WHERE id = $1 FOR UPDATE', [quote.cartId]);
      const { rows: consumed } = await client.query<{
        product_id: string;
        sku: string;
        quantity: number;
      }>('DELETE FROM cart_items WHERE cart_id = $1 RETURNING product_id, sku, quantity', [
        quote.cartId,
      ]);
      const expected = new Map<string, number>();
      for (const store of quote.stores) {
        for (const line of store.lines)
          expected.set(`${line.productId}:${line.sku}`, line.quantity);
      }
      if (
        consumed.length !== expected.size ||
        consumed.some((row) => expected.get(`${row.product_id}:${row.sku}`) !== row.quantity)
      ) {
        throw new ConflictException('Your cart changed or was already checked out');
      }
      const deadline = new Date(Date.now() + this.config.paymentWindowMinutes * 60_000);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO orders (number, idempotency_key, buyer_id, buyer_email, buyer_name, currency, fx_rate, subtotal,
           tax_total, total, shipping_address, payment_deadline)
         VALUES (nextval('order_number'), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          idemKey,
          user.sub,
          user.email,
          user.name,
          currency,
          quote.rate,
          quote.subtotal,
          quote.tax,
          quote.total,
          JSON.stringify(delivery),
          deadline,
        ],
      );
      orderId = rows[0].id;
      const eventLines = [];
      for (const store of quote.stores) {
        for (const line of store.lines) {
          const { tax } = splitTax(line.total, line.taxRate);
          const { rows: so } = await client.query<{ id: string }>(
            `INSERT INTO seller_orders (order_id, store_id, store_name, subtotal, tax, total, commission)
             VALUES ($1, $2, $3, $4, $5, $4, $6) RETURNING id`,
            [
              orderId,
              store.storeId,
              store.storeName,
              line.total,
              tax,
              Math.round(line.total * this.config.commissionRate),
            ],
          );
          const lineBrief =
            line.listingType === 'commission'
              ? line.brief?.trim() || delivery.brief?.trim() || null
              : null;
          const lineRefs = line.listingType === 'commission' ? (line.referenceUrls ?? []) : [];
          await client.query(
            `INSERT INTO order_lines (order_id, seller_order_id, product_id, sku, title, image, options, quantity, unit_price, tax_rate, total, listing_type, delivery_days, revisions, brief, reference_urls, license, asset_version, require_acceptance)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
            [
              orderId,
              so[0].id,
              line.productId,
              line.sku,
              line.title,
              line.image,
              JSON.stringify(line.options),
              line.quantity,
              line.unitPrice,
              line.taxRate,
              line.total,
              line.listingType,
              line.deliveryDays,
              line.revisions,
              lineBrief,
              JSON.stringify(lineRefs),
              line.license,
              line.assetVersion,
              line.requireAcceptance,
            ],
          );
          eventLines.push({
            sellerOrderId: so[0].id,
            storeId: store.storeId,
            productId: line.productId,
            variantSku: line.sku,
            title: line.title,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            ...(lineBrief && { brief: lineBrief }),
            ...(lineRefs.length > 0 && { referenceUrls: lineRefs }),
          });
        }
      }
      await client.query(
        `INSERT INTO status_history (order_id, status, note) VALUES ($1, 'pending_payment', 'Order placed')`,
        [orderId],
      );
      await stage(
        this.bus,
        client,
        'order.placed',
        {
          orderId,
          buyerId: user.sub,
          buyerEmail: user.email,
          currency,
          total: quote.total,
          lines: eventLines,
        },
        orderId,
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (idemKey && (error as { code?: string })?.code === '23505') {
        const winnerId = await findExistingOrder();
        if (winnerId) return this.orders.detail(winnerId, user);
      }
      throw error;
    } finally {
      client.release();
    }
    return this.orders.detail(orderId!, user);
  }
}
