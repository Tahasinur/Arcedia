import { sql } from 'drizzle-orm';
import type { Delivery, ListingType } from '@arcedia/contracts';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/** Guest carts use the anonymous id from the web app; account carts are keyed by user. */
export const carts = pgTable(
  'carts',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('carts_user_key').on(t.userId)],
);

export const cartItems = pgTable(
  'cart_items',
  {
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 64 }).notNull(),
    sku: varchar('sku', { length: 80 }).notNull(),
    quantity: integer('quantity').notNull(),
    brief: text('brief'),
    referenceUrls: jsonb('reference_urls').$type<string[]>().notNull().default([]),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.cartId, t.sku] })],
);

export const orderNumber = pgSequence('order_number', { startWith: 5000 });

export const ORDER_STATUSES = [
  'pending_payment',
  'paid',
  'completed',
  'cancelled',
  'partially_refunded',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const SELLER_ORDER_STATUSES = [
  'pending_payment',
  'pending_acceptance',
  'paid',
  'in_progress',
  'reviewing',
  'disputed',
  'completed',
  'cancelled',
  'refunded',
] as const;
export type SellerOrderStatus = (typeof SELLER_ORDER_STATUSES)[number];

/**
 * One checkout = one order (one payment). It is split into one seller order per line, because
 * every line is its own trade: delivered, approved, paid out or refunded separately. After
 * payment the `trades` service decides the status of each one.
 */
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number').notNull().unique(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    buyerId: uuid('buyer_id').notNull(),
    buyerEmail: varchar('buyer_email', { length: 254 }).notNull(),
    buyerName: varchar('buyer_name', { length: 120 }).notNull(),
    currency: varchar('currency', { length: 3 }).notNull(),
    /** BDT per USD used for this order. */
    fxRate: numeric('fx_rate', { precision: 12, scale: 4 }).notNull(),
    subtotal: bigint('subtotal', { mode: 'number' }).notNull(),
    taxTotal: bigint('tax_total', { mode: 'number' }).notNull(),
    couponCode: varchar('coupon_code', { length: 32 }),
    discount: bigint('discount', { mode: 'number' }).notNull().default(0),
    total: bigint('total', { mode: 'number' }).notNull(),
    status: varchar('status', { length: 20 })
      .$type<OrderStatus>()
      .notNull()
      .default('pending_payment'),
    /** Delivery email and commission brief. The column keeps its original name. */
    delivery: jsonb('shipping_address').$type<Delivery>().notNull(),
    cancelReason: text('cancel_reason'),
    paymentDeadline: timestamp('payment_deadline', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('orders_buyer').on(t.buyerId, t.createdAt),
    index('orders_status').on(t.status),
    uniqueIndex('orders_buyer_idempotency_key')
      .on(t.buyerId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index('orders_pending_payment_deadline_idx')
      .on(t.paymentDeadline)
      .where(sql`${t.status} = 'pending_payment'`),
  ],
);

export const sellerOrders = pgTable(
  'seller_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull(),
    storeName: varchar('store_name', { length: 80 }).notNull(),
    status: varchar('status', { length: 20 })
      .$type<SellerOrderStatus>()
      .notNull()
      .default('pending_payment'),
    subtotal: bigint('subtotal', { mode: 'number' }).notNull(),
    tax: bigint('tax', { mode: 'number' }).notNull(),
    total: bigint('total', { mode: 'number' }).notNull(),
    /** Marketplace fee retained from the seller's payout. */
    commission: bigint('commission', { mode: 'number' }).notNull(),
    refunded: bigint('refunded', { mode: 'number' }).notNull().default(0),
    /** Version of the last trade event applied; older events that arrive late are ignored. */
    tradeVersion: integer('trade_version').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('seller_orders_store').on(t.storeId, t.updatedAt),
    index('seller_orders_order').on(t.orderId),
  ],
);

export const orderLines = pgTable(
  'order_lines',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    sellerOrderId: uuid('seller_order_id')
      .notNull()
      .references(() => sellerOrders.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 64 }).notNull(),
    sku: varchar('sku', { length: 80 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    image: text('image'),
    options: jsonb('options').$type<Record<string, string>>().notNull().default({}),
    /** What was agreed at checkout. Later edits to the listing do not change it. */
    listingType: varchar('listing_type', { length: 12 })
      .$type<ListingType>()
      .notNull()
      .default('asset'),
    deliveryDays: integer('delivery_days'),
    revisions: integer('revisions'),
    brief: text('brief'),
    referenceUrls: jsonb('reference_urls').$type<string[]>().notNull().default([]),
    license: varchar('license', { length: 20 }).notNull().default('personal'),
    assetVersion: varchar('asset_version', { length: 32 }),
    requireAcceptance: boolean('require_acceptance').notNull().default(false),
    quantity: integer('quantity').notNull(),
    unitPrice: bigint('unit_price', { mode: 'number' }).notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 4 }).notNull(),
    total: bigint('total', { mode: 'number' }).notNull(),
  },
  (t) => [
    index('order_lines_buyer_product').on(t.productId),
    index('order_lines_order_idx').on(t.orderId),
    index('order_lines_seller_order_idx').on(t.sellerOrderId),
  ],
);

export const statusHistory = pgTable(
  'status_history',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    sellerOrderId: uuid('seller_order_id'),
    status: varchar('status', { length: 20 }).notNull(),
    note: text('note'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('status_history_order_idx').on(t.orderId)],
);

export const outbox = pgTable(
  'outbox',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    eventId: uuid('event_id').notNull().unique(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (t) => [
    index('outbox_unpublished_idx')
      .on(t.id)
      .where(sql`${t.publishedAt} IS NULL`),
  ],
);

export const coupons = pgTable(
  'coupons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 32 }).notNull(),
    storeId: uuid('store_id'),
    discountType: varchar('discount_type', { length: 12 })
      .$type<'percent' | 'fixed_usd'>()
      .notNull(),
    discountValue: integer('discount_value').notNull(),
    minOrderUsd: integer('min_order_usd').notNull().default(0),
    maxUses: integer('max_uses'),
    usedCount: integer('used_count').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('coupons_code_key').on(sql`upper(${t.code})`),
    index('coupons_store_idx').on(t.storeId),
  ],
);

export type Order = typeof orders.$inferSelect;
export type SellerOrder = typeof sellerOrders.$inferSelect;
export type OrderLine = typeof orderLines.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
