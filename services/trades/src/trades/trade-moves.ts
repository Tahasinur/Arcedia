import type { TradeActor, TradeMove, TradeState } from '@arcedia/contracts';

type Move = { from: TradeState[]; to: TradeState; by: TradeActor[] };

/** The only allowed changes of state. Completed, refunded and cancelled have no way out. */
export const MOVES: Record<Exclude<TradeMove, 'placed'>, Move> = {
  cancel: { from: ['awaiting_payment'], to: 'cancelled', by: ['system'] },
  fund_commission: { from: ['awaiting_payment'], to: 'in_progress', by: ['system'] },
  fund_commission_pending: { from: ['awaiting_payment'], to: 'pending_acceptance', by: ['system'] },
  accept_commission: { from: ['pending_acceptance'], to: 'in_progress', by: ['seller'] },
  decline_commission: { from: ['pending_acceptance'], to: 'refunded', by: ['seller'] },
  accept_expired: { from: ['pending_acceptance'], to: 'refunded', by: ['system'] },
  fund_asset: { from: ['awaiting_payment'], to: 'reviewing', by: ['system'] },
  deliver: { from: ['in_progress'], to: 'reviewing', by: ['seller'] },
  request_changes: { from: ['reviewing'], to: 'in_progress', by: ['buyer'] },
  approve: { from: ['reviewing'], to: 'completed', by: ['buyer'] },
  review_ended: { from: ['reviewing'], to: 'completed', by: ['system'] },
  deadline_missed: { from: ['in_progress'], to: 'refunded', by: ['system'] },
  mutual_cancel: {
    from: ['pending_acceptance', 'in_progress'],
    to: 'refunded',
    by: ['buyer', 'seller'],
  },
  dispute: { from: ['in_progress', 'reviewing'], to: 'disputed', by: ['buyer', 'seller'] },
  decide_creator: { from: ['disputed'], to: 'completed', by: ['seller', 'admin'] },
  decide_buyer: { from: ['disputed'], to: 'refunded', by: ['seller', 'admin'] },
};

export type MoveName = keyof typeof MOVES;

export const canMove = (move: MoveName, state: TradeState, actor: TradeActor) =>
  MOVES[move].from.includes(state) && MOVES[move].by.includes(actor);

export const FINAL_STATES: TradeState[] = ['completed', 'refunded', 'cancelled'];
