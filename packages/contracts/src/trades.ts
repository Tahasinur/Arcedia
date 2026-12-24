/**
 * One order line = one trade = one held payment. `trades` decides the state; `payments` is the
 * only service that moves money.
 */
export const TRADE_STATES = [
  'awaiting_payment',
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
  'fund_asset',
  'deliver',
  'request_changes',
  'approve',
  'review_ended',
  'deadline_missed',
  'dispute',
  'decide_creator',
  'decide_buyer',
] as const;
export type TradeMove = (typeof TRADE_MOVES)[number];

export type TradeActor = 'buyer' | 'seller' | 'admin' | 'system';
