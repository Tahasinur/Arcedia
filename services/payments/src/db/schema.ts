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
  boolean,
} from 'drizzle-orm/pg-core';

export const PAYMENT_STATUSES = [
  'requires_payment',
  'succeeded',
  'failed',
  'cancelled',
  'partially_refunded',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PROVIDERS = ['stripe', 'mock', 'sslcommerz'] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];

export const PAYOUT_METHODS = ['stripe', 'payoneer', 'wise', 'bkash'] as const;
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];

export const KYC_STATUSES = ['unverified', 'pending', 'verified', 'rejected'] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

export const TAX_FORM_TYPES = ['W-8BEN', 'W-9', 'BD_TIN'] as const;
export type TaxFormType = (typeof TAX_FORM_TYPES)[number];

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id').notNull(),
    buyerId: uuid('buyer_id').notNull(),
    provider: varchar('provider', { length: 20 }).$type<PaymentProviderName>().notNull(),
    /** Stripe PaymentIntent id (or mock reference). */
    providerRef: varchar('provider_ref', { length: 80 }),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    refunded: bigint('refunded', { mode: 'number' }).notNull().default(0),
    currency: varchar('currency', { length: 3 }).notNull(),
    status: varchar('status', { length: 20 })
      .$type<PaymentStatus>()
      .notNull()
      .default('requires_payment'),
    failureReason: text('failure_reason'),
    cardBrand: varchar('card_brand', { length: 20 }),
    cardLast4: varchar('card_last4', { length: 4 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('payments_order_key').on(t.orderId), index('payments_ref').on(t.providerRef)],
);

export const TRANSFER_STATUSES = [
  'held',
  'releasing',
  'refunding',
  'released',
  'reversed',
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

/**
 * The held money, one row per trade. It leaves `held` through one conditional update that sets
 * `releasing` or `refunding`, so only one of the two can ever win. The payment provider is
 * called after that, never before.
 */
export const transfers = pgTable(
  'transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    orderId: uuid('order_id').notNull(),
    sellerOrderId: uuid('seller_order_id').notNull(),
    storeId: uuid('store_id').notNull(),
    storeName: varchar('store_name', { length: 80 }).notNull(),
    gross: bigint('gross', { mode: 'number' }).notNull(),
    commission: bigint('commission', { mode: 'number' }).notNull(),
    /** The creator's share. Always gross = amount + commission + refunded. */
    amount: bigint('amount', { mode: 'number' }).notNull(),
    refunded: bigint('refunded', { mode: 'number' }).notNull().default(0),
    currency: varchar('currency', { length: 3 }).notNull(),
    status: varchar('status', { length: 12 }).$type<TransferStatus>().notNull().default('held'),
    /** The trade was completed: after `refundDue` goes back to the buyer, pay the creator. */
    payoutDue: boolean('payout_due').notNull().default(false),
    refundDue: bigint('refund_due', { mode: 'number' }).notNull().default(0),
    /** Frozen while a card chargeback / bank dispute is open on the parent payment (BIZ-07). */
    frozen: boolean('frozen').notNull().default(false),
    /** When `releasing` or `refunding` was claimed, to find work a crash left unfinished. */
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    providerRef: varchar('provider_ref', { length: 80 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('transfers_seller_order_key').on(t.sellerOrderId),
    index('transfers_store').on(t.storeId, t.createdAt),
    index('transfers_order_idx').on(t.orderId),
    index('transfers_status_claimed_idx')
      .on(t.status, t.claimedAt)
      .where(sql`${t.status} IN ('releasing', 'refunding')`),
    index('transfers_held_payout_due_idx')
      .on(t.id)
      .where(sql`${t.status} = 'held' AND ${t.payoutDue} = true`),
    check('transfers_adds_up', sql`${t.gross} = ${t.amount} + ${t.commission} + ${t.refunded}`),
    check('transfers_not_negative', sql`LEAST(${t.amount}, ${t.commission}, ${t.refunded}) >= 0`),
  ],
);

export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    sellerOrderId: uuid('seller_order_id').notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    reason: varchar('reason', { length: 60 }).notNull(),
    providerRef: varchar('provider_ref', { length: 80 }),
    status: varchar('status', { length: 10 })
      .$type<'pending' | 'succeeded'>()
      .notNull()
      .default('pending'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
    /** Trade or cancellation that caused it. Also the provider's idempotency key. */
    sourceId: varchar('source_id', { length: 80 }).notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('refunds_payment_idx').on(t.paymentId),
    index('refunds_pending_claimed_idx')
      .on(t.status, t.claimedAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

export const connectedAccounts = pgTable(
  'connected_accounts',
  {
    storeId: uuid('store_id').primaryKey(),
    provider: varchar('provider', { length: 10 }).notNull(),
    providerAccountId: varchar('provider_account_id', { length: 80 }),
    payoutsEnabled: boolean('payouts_enabled').notNull().default(false),
    /** Cross-border & Bangladesh payout rails (BIZ-07 / BIZ-08). */
    payoutMethod: varchar('payout_method', { length: 20 })
      .$type<PayoutMethod>()
      .notNull()
      .default('stripe'),
    payoutDestination: varchar('payout_destination', { length: 160 }),
    country: varchar('country', { length: 2 }).notNull().default('US'),
    taxFormType: varchar('tax_form_type', { length: 16 }).$type<TaxFormType>(),
    taxIdLast4: varchar('tax_id_last4', { length: 8 }),
    kycStatus: varchar('kyc_status', { length: 16 })
      .$type<KycStatus>()
      .notNull()
      .default('unverified'),
    kycSubmittedAt: timestamp('kyc_submitted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('connected_accounts_provider_idx').on(t.providerAccountId)],
);

export const chargebacks = pgTable(
  'chargebacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    providerDisputeId: varchar('provider_dispute_id', { length: 80 }).notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    currency: varchar('currency', { length: 3 }).notNull(),
    reason: varchar('reason', { length: 80 }).notNull(),
    status: varchar('status', { length: 16 })
      .$type<'open' | 'won' | 'lost'>()
      .notNull()
      .default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('chargebacks_provider_dispute_key').on(t.providerDisputeId),
    index('chargebacks_payment_idx').on(t.paymentId),
  ],
);

/** The buyer's customer record at the processor (Stripe Customer), needed to save cards. */
export const paymentCustomers = pgTable('payment_customers', {
  userId: uuid('user_id').primaryKey(),
  provider: varchar('provider', { length: 10 }).notNull(),
  providerCustomerId: varchar('provider_customer_id', { length: 80 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Saved cards. Only the processor's reference and display data are stored: never the number
 * or the CVC (Stripe keeps the card; the simulated processor only validates it).
 */
export const paymentMethods = pgTable(
  'payment_methods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    provider: varchar('provider', { length: 10 }).$type<'stripe' | 'mock'>().notNull(),
    providerRef: varchar('provider_ref', { length: 80 }).notNull(),
    brand: varchar('brand', { length: 20 }).notNull(),
    last4: varchar('last4', { length: 4 }).notNull(),
    expMonth: integer('exp_month').notNull(),
    expYear: integer('exp_year').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('payment_methods_user').on(t.userId, t.createdAt),
    uniqueIndex('payment_methods_ref_key').on(t.providerRef),
    uniqueIndex('payment_methods_user_default_key')
      .on(t.userId, t.provider)
      .where(sql`${t.isDefault} = true`),
  ],
);

/** Stripe webhook ids already handled (Stripe retries deliveries). */
export const webhookEvents = pgTable('webhook_events', {
  id: varchar('id', { length: 80 }).primaryKey(),
  type: varchar('type', { length: 60 }).notNull(),
  payload: jsonb('payload'),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});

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

export type Payment = typeof payments.$inferSelect;
export type Transfer = typeof transfers.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
export type PaymentMethod = typeof paymentMethods.$inferSelect;
