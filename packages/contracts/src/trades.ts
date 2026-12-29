/**
 * One order line = one trade = one held payment. `trades` decides the state; `payments` is the
 * only service that moves money.
 */
export const TRADE_STATES = [
  'awaiting_payment',
  'pending_acceptance',
  'in_progress',
  'reviewing',
  'disputed',
  'completed',
  'refunded',
  'cancelled',
] as const;
export type TradeState = (typeof TRADE_STATES)[number];

/** Every way a trade can change state. Stored in the timeline as the reason. */
export const TRADE_MOVES = [
  'placed',
  'cancel',
  'fund_commission',
  'fund_commission_pending',
  'accept_commission',
  'decline_commission',
  'accept_expired',
  'fund_asset',
  'deliver',
  'request_changes',
  'approve',
  'review_ended',
  'deadline_missed',
  'mutual_cancel',
  'dispute',
  'decide_creator',
  'decide_buyer',
] as const;
export type TradeMove = (typeof TRADE_MOVES)[number];

export type TradeActor = 'buyer' | 'seller' | 'admin' | 'system';

export const TRADE_FILE_KINDS = ['preview', 'final', 'reference'] as const;
export type TradeFileKind = (typeof TRADE_FILE_KINDS)[number];

export interface TradeMilestone {
  title: string;
  status: 'pending' | 'submitted' | 'approved';
  note?: string;
  updatedAt: string;
}

export interface StoreSocialLinks {
  website?: string;
  twitter?: string;
  github?: string;
  artstation?: string;
  itch?: string;
}
