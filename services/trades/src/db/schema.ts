import type {
  Currency,
  License,
  ListingType,
  TradeActor,
  TradeFileKind,
  TradeMilestone,
  TradeMove,
  TradeState,
} from '@arcedia/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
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
    referenceUrls: jsonb('reference_urls').$type<string[]>().notNull().default([]),
    license: varchar('license', { length: 20 }).$type<License>().notNull().default('personal'),
    assetVersion: varchar('asset_version', { length: 32 }),
    deliveryDays: integer('delivery_days'),
    revisionsLeft: integer('revisions_left').notNull().default(0),
    requireAcceptance: boolean('require_acceptance').notNull().default(false),
    /** Set while the creator decides whether to accept a commission brief. */
    acceptBy: timestamp('accept_by', { withTimezone: true }),
    /** Set only while the creator is working. */
    deliverBy: timestamp('deliver_by', { withTimezone: true }),
    /** Set only while the buyer is checking. */
    reviewUntil: timestamp('review_until', { withTimezone: true }),
    /** Pending mutually agreed deadline extension request. */
    extensionDays: integer('extension_days'),
    extensionReason: text('extension_reason'),
    extensionRequestedAt: timestamp('extension_requested_at', { withTimezone: true }),
    /** Pending mutual cancellation request. */
    cancelRequestedBy: varchar('cancel_requested_by', { length: 10 }).$type<'buyer' | 'seller'>(),
    cancelReason: text('cancel_reason'),
    /** Multi-stage commission milestones (e.g. Sketch -> Lineart -> Final). */
    milestones: jsonb('milestones').$type<TradeMilestone[]>().notNull().default([]),
    /** Optional post-approval tip amount in minor units. */
    tipAmount: bigint('tip_amount', { mode: 'number' }).notNull().default(0),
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
    index('trades_accept_by')
      .on(t.acceptBy)
      .where(sql`${t.state} = 'pending_acceptance'`),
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
      sql`${t.state} IN ('awaiting_payment','pending_acceptance','in_progress','reviewing','disputed','completed','refunded','cancelled')`,
    ),
    check('trades_refund_within_amount', sql`${t.refundAmount} BETWEEN 0 AND ${t.amount}`),
    check('trades_revisions_not_negative', sql`${t.revisionsLeft} >= 0`),
  ],
);

/** Each creator delivery snapshot (version 1, 2, ...). */
export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tradeId: uuid('trade_id')
      .notNull()
      .references(() => trades.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    message: text('message').notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('deliveries_trade_idx').on(t.tradeId, t.version)],
);

/** Private SafeTrade files (previews, locked final deliverables, and buyer references). */
export const tradeFiles = pgTable(
  'trade_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tradeId: uuid('trade_id')
      .notNull()
      .references(() => trades.id, { onDelete: 'cascade' }),
    deliveryId: uuid('delivery_id').references(() => deliveries.id, { onDelete: 'set null' }),
    kind: varchar('kind', { length: 16 }).$type<TradeFileKind>().notNull(),
    filename: varchar('filename', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 120 }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    storageKey: text('storage_key').notNull(),
    scanStatus: varchar('scan_status', { length: 16 }).notNull().default('clean'),
    watermarked: boolean('watermarked').notNull().default(false),
    uploadedBy: uuid('uploaded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('trade_files_trade_idx').on(t.tradeId, t.createdAt)],
);

/** Immutable audit log of every presigned download issued for a trade deliverable. */
export const downloadLog = pgTable(
  'download_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tradeId: uuid('trade_id')
      .notNull()
      .references(() => trades.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => tradeFiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    ip: varchar('ip', { length: 64 }),
    userAgent: text('user_agent'),
    downloadedAt: timestamp('downloaded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('download_log_trade_idx').on(t.tradeId, t.downloadedAt),
    index('download_log_file_idx').on(t.fileId),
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
    reason: varchar('reason', { length: 28 }).$type<TradeMove>().notNull(),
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
export type Delivery = typeof deliveries.$inferSelect;
export type TradeFile = typeof tradeFiles.$inferSelect;
export type Dispute = typeof disputes.$inferSelect;
