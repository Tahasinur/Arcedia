import type { Currency, ListingType, TradeActor, TradeMove, TradeState } from '@arcedia/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/** One order line = one trade = one held payment. A trade has exactly one state. */
export const trades = pgTable(
  'trades',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Short number for the public status page. */
    reference: varchar('reference', { length: 20 }).notNull(),
    orderId: uuid('order_id').notNull(),
    orderNumber: integer('order_number').notNull(),
    /** Orders makes one seller order per line, and payments one held transfer for it. */
    sellerOrderId: uuid('seller_order_id').notNull(),
    productId: varchar('product_id', { length: 64 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    image: text('image'),
    quantity: integer('quantity').notNull(),
    type: varchar('type', { length: 12 }).$type<ListingType>().notNull(),
    buyerId: uuid('buyer_id').notNull(),
    buyerName: varchar('buyer_name', { length: 120 }).notNull(),
    storeId: uuid('store_id').notNull(),
    storeName: varchar('store_name', { length: 80 }).notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    currency: varchar('currency', { length: 3 }).$type<Currency>().notNull(),
    state: varchar('state', { length: 20 })
      .$type<TradeState>()
      .notNull()
      .default('awaiting_payment'),
    brief: text('brief'),
    deliveryDays: integer('delivery_days'),
    revisionsLeft: integer('revisions_left').notNull().default(0),
    /** Set only while the creator is working. */
    deliverBy: timestamp('deliver_by', { withTimezone: true }),
    /** Set only while the buyer is checking. */
    reviewUntil: timestamp('review_until', { withTimezone: true }),
    /** Part of the price sent back to the buyer when a problem is settled halfway. */
    refundAmount: bigint('refund_amount', { mode: 'number' }).notNull().default(0),
    /** When payments was last told to move the money, and when it confirmed. */
    announcedAt: timestamp('announced_at', { withTimezone: true }),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('trades_seller_order_key').on(t.sellerOrderId),
    uniqueIndex('trades_reference_key').on(t.reference),
    index('trades_order').on(t.orderId),
    index('trades_buyer').on(t.buyerId, t.updatedAt),
    index('trades_store').on(t.storeId, t.updatedAt),
    index('trades_deliver_by').on(t.deliverBy),
    index('trades_review_until').on(t.reviewUntil),
    index('trades_unsettled_announced_idx')
      .on(t.state, t.announcedAt)
      .where(sql`${t.settledAt} IS NULL AND ${t.state} IN ('completed', 'refunded')`),
    index('trades_awaiting_payment_updated_idx')
      .on(t.updatedAt)
      .where(sql`${t.state} = 'awaiting_payment'`),
    check(
      'trades_state_known',
      sql`${t.state} IN ('awaiting_payment','in_progress','reviewing','disputed','completed','refunded','cancelled')`,
    ),
    check('trades_refund_within_amount', sql`${t.refundAmount} BETWEEN 0 AND ${t.amount}`),
    check('trades_revisions_not_negative', sql`${t.revisionsLeft} >= 0`),
  ],
);

/** The timeline. Rows are only ever added; the migration blocks changing or deleting them. */
export const tradeEvents = pgTable(
  'trade_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tradeId: uuid('trade_id')
      .notNull()
      .references(() => trades.id),
    fromState: varchar('from_state', { length: 20 }).$type<TradeState>(),
    toState: varchar('to_state', { length: 20 }).$type<TradeState>().notNull(),
    actor: varchar('actor', { length: 10 }).$type<TradeActor>().notNull(),
    reason: varchar('reason', { length: 20 }).$type<TradeMove>().notNull(),
    /** What the person wrote. Never shown on the public status page. */
    note: text('note'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('trade_events_trade').on(t.tradeId, t.id)],
);

export const DISPUTE_REASONS = [
  'not_received',
  'late',
  'not_as_described',
  'files_broken',
  'copied_work',
] as const;
export const DISPUTE_STATUSES = ['open', 'seller_rejected', 'escalated', 'resolved'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Unique: once a dispute is settled the trade is over, so there is never a second one. */
    tradeId: uuid('trade_id')
      .notNull()
      .references(() => trades.id),
    orderId: uuid('order_id').notNull(),
    sellerOrderId: uuid('seller_order_id').notNull(),
    storeId: uuid('store_id').notNull(),
    buyerId: uuid('buyer_id').notNull(),
    reason: varchar('reason', { length: 20 }).notNull(),
    description: text('description').notNull(),
    requestedAmount: bigint('requested_amount', { mode: 'number' }).notNull(),
    maxAmount: bigint('max_amount', { mode: 'number' }).notNull(),
    currency: varchar('currency', { length: 3 }).$type<Currency>().notNull(),
    status: varchar('status', { length: 20 }).$type<DisputeStatus>().notNull().default('open'),
    resolution: varchar('resolution', { length: 20 }).$type<
      'refund' | 'partial_refund' | 'rejected'
    >(),
    refundAmount: bigint('refund_amount', { mode: 'number' }),
    sellerDeadline: timestamp('seller_deadline', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('disputes_trade_key').on(t.tradeId),
    index('disputes_buyer').on(t.buyerId),
    index('disputes_store').on(t.storeId),
    index('disputes_status').on(t.status),
  ],
);

export const disputeMessages = pgTable(
  'dispute_messages',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    disputeId: uuid('dispute_id')
      .notNull()
      .references(() => disputes.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id'),
    authorRole: varchar('author_role', { length: 10 })
      .$type<'buyer' | 'seller' | 'admin' | 'system'>()
      .notNull(),
    text: text('text').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('dispute_messages_dispute_idx').on(t.disputeId)],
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

export type Trade = typeof trades.$inferSelect;
export type Dispute = typeof disputes.$inferSelect;
