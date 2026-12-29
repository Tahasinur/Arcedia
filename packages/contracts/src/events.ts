import type { Currency } from './money.js';
import type { TradeMove, TradeState } from './trades.js';

/**
 * Every message on the `arcedia:events` stream is an envelope around one of these
 * payloads. `correlationId` follows a business flow (usually the order id) across services.
 */
export interface EventEnvelope<T extends EventType = EventType> {
  id: string;
  type: T;
  source: string;
  occurredAt: string;
  correlationId: string;
  data: EventPayloads[T];
}

export interface OrderLineEvent {
  sellerOrderId: string;
  storeId: string;
  productId: string;
  variantSku: string;
  title: string;
  quantity: number;
  /** Unit price in the order currency, tax included, minor units. */
  unitPrice: number;
  brief?: string | null;
  referenceUrls?: string[];
}

export interface TradeEvent {
  tradeId: string;
  orderId: string;
  sellerOrderId: string;
  storeId: string;
  buyerId: string;
  title: string;
  state: TradeState;
  reason: TradeMove;
  /** Grows with every change, so consumers can ignore events that arrive late. */
  version: number;
  /** Sent again because the money had not been confirmed as settled. */
  repeat?: boolean;
}

export interface EventPayloads {
  // identity
  'user.registered': { userId: string; email: string; name: string; locale: string };
  'user.verification_requested': {
    userId: string;
    email: string;
    name: string;
    locale: string;
    code: string;
  };
  'store.opened': { storeId: string; ownerId: string; name: string; slug: string };
  'store.status_changed': { storeId: string; status: 'active' | 'suspended' };
  'store.updated': { storeId: string; name: string; slug: string; logoUrl?: string | null };

  // catalog
  'product.published': {
    productId: string;
    storeId: string;
    slug?: string;
    title: string;
    category: string;
    priceUsd: number;
    imageUrl?: string;
  };
  'dmca.strike_issued': {
    claimId: string;
    productId: string;
    storeId: string;
    reason: string;
  };
  'product.updated': { productId: string; storeId: string; title: string; category: string };
  'product.unpublished': { productId: string; storeId: string };
  'product.price_changed': {
    productId: string;
    title: string;
    oldPriceUsd: number;
    newPriceUsd: number;
  };
  'product.version_released': {
    productId: string;
    storeId: string;
    title: string;
    version: string;
    changelog: string;
  };
  'stock.reserved': { orderId: string };
  'stock.rejected': { orderId: string; reason: string; sku?: string };
  'stock.released': { orderId: string };

  // orders
  'order.placed': {
    orderId: string;
    buyerId: string;
    buyerEmail: string;
    currency: Currency;
    total: number;
    lines: OrderLineEvent[];
  };
  'order.paid': { orderId: string; buyerId: string };
  'order.cancelled': { orderId: string; buyerId: string; reason: string };
  'seller_order.status_changed': {
    orderId: string;
    sellerOrderId: string;
    storeId: string;
    buyerId: string;
    status:
      | 'pending_payment'
      | 'pending_acceptance'
      | 'paid'
      | 'in_progress'
      | 'reviewing'
      | 'completed'
      | 'disputed'
      | 'partially_refunded'
      | 'refunded'
      | 'cancelled';
  };

  // payments
  'payment.succeeded': { orderId: string; paymentId: string; amount: number; currency: Currency };
  'payment.failed': { orderId: string; paymentId: string; reason: string };
  'payment.chargeback_opened': {
    orderId: string;
    paymentId: string;
    disputeId: string;
    amount: number;
    currency: Currency;
    reason: string;
  };
  'refund.succeeded': {
    orderId: string;
    sellerOrderId: string;
    amount: number;
    /** Everything refunded so far for this seller order, so handling it twice is harmless. */
    refundedTotal: number;
    currency: Currency;
    repeat?: boolean;
  };
  /** The creator's share has been sent. */
  'payout.released': {
    orderId: string;
    sellerOrderId: string;
    storeId: string;
    amount: number;
    currency: Currency;
  };
  'store.payouts_enabled': { storeId: string };

  // trades
  'trade.funded': TradeEvent;
  'trade.delivered': TradeEvent;
  'trade.changes_requested': TradeEvent;
  'trade.disputed': TradeEvent;
  /** Pay the creator, after sending `refundAmount` back to the buyer. */
  'trade.completed': TradeEvent & { refundAmount: number };
  /** Send everything back to the buyer. */
  'trade.refund_due': TradeEvent;
  /** Payments confirmed that the money arrived. */
  'trade.settled': TradeEvent;
  'dispute.opened': { disputeId: string; orderId: string; sellerOrderId: string; storeId: string };
  'dispute.resolved': {
    disputeId: string;
    orderId: string;
    sellerOrderId: string;
    resolution: 'refund' | 'partial_refund' | 'rejected';
    refundAmount: number;
    currency: Currency;
  };

  // engagement
  'review.created': { reviewId: string; productId: string; storeId: string; rating: number };
}

export type EventType = keyof EventPayloads;

export const EVENTS_STREAM = 'arcedia:events';
