import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { asc, desc, eq } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import type pg from 'pg';
import type { EventType, TradeActor, TradeEvent } from '@arcedia/contracts';
import { EventBus, stageEvent, type AuthUser } from '@arcedia/service-kit';
import { OrdersClient } from '../clients/orders.client.js';
import { CONFIG, type TradesConfig } from '../config.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import { disputes, tradeEvents, trades, type Trade } from '../db/schema.js';
import { canMove, MOVES, type MoveName } from './trade-moves.js';

export type Tx = pg.PoolClient;

/** What other services hear about each move. */
const EVENTS: Record<MoveName, EventType | null> = {
  cancel: null,
  fund_commission: 'trade.funded',
  fund_asset: 'trade.funded',
  deliver: 'trade.delivered',
  request_changes: 'trade.changes_requested',
  approve: 'trade.completed',
  review_ended: 'trade.completed',
  deadline_missed: 'trade.refund_due',
  dispute: 'trade.disputed',
  decide_creator: 'trade.completed',
  decide_buyer: 'trade.refund_due',
};

const COLUMNS = `id, reference, order_id AS "orderId", order_number AS "orderNumber",
  seller_order_id AS "sellerOrderId", product_id AS "productId", title, image, quantity, type,
  buyer_id AS "buyerId", buyer_name AS "buyerName", store_id AS "storeId",
  store_name AS "storeName", amount, currency, state, brief, delivery_days AS "deliveryDays",
  revisions_left AS "revisionsLeft", deliver_by AS "deliverBy", review_until AS "reviewUntil",
  refund_amount AS "refundAmount", announced_at AS "announcedAt", settled_at AS "settledAt",
  version, created_at AS "createdAt", updated_at AS "updatedAt"`;

type Locked = Trade & { deadlinePassed: boolean };

export interface MoveOptions {
  note?: string;
  refundAmount?: number;
  /** Runs in the same transaction, after the move is known to be allowed. */
  within?: (tx: Tx, trade: Trade) => Promise<void>;
}

@Injectable()
export class TradesService {
  private readonly logger = new Logger(TradesService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: TradesConfig,
    private readonly orders: OrdersClient,
    private readonly bus: EventBus,
  ) {}

  async tx<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private event(trade: Trade, reason: TradeEvent['reason'], repeat = false): TradeEvent {
    return {
      tradeId: trade.id,
      orderId: trade.orderId,
      sellerOrderId: trade.sellerOrderId,
      storeId: trade.storeId,
      buyerId: trade.buyerId,
      title: trade.title,
      state: trade.state,
      reason,
      version: trade.version,
      ...(repeat && { repeat }),
    };
  }

  private stage(
    tx: Tx,
    type: EventType,
    trade: Trade,
    reason: TradeEvent['reason'],
    again = false,
  ) {
    const data = this.event(trade, reason, again);
    const event =
      type === 'trade.completed'
        ? this.bus.build(type, { ...data, refundAmount: trade.refundAmount }, trade.orderId)
        : this.bus.build(type as 'trade.refund_due', data, trade.orderId);
    return stageEvent(tx, event);
  }

  // ---------------- changing state ----------------

  /**
   * Every change of state goes through here: lock the row, check the move is allowed, write the
   * new state, its deadline, a timeline row and the event, all in one transaction. Two people
   * acting at the same moment are served one after the other, and the second is refused.
   *
   * People get an error when the move is not allowed. The system gets null, because handling the
   * same event or timer twice must change nothing.
   */
  async move(
    tradeId: string,
    name: MoveName,
    actor: TradeActor,
    options: MoveOptions = {},
  ): Promise<Trade | null> {
    return this.tx(async (tx) => {
      // The database clock decides deadlines, so the answer is the same on every server.
      const { rows } = await tx.query<Locked>(
        `SELECT ${COLUMNS}, coalesce(deliver_by, review_until) <= now() AS "deadlinePassed"
         FROM trades WHERE id = $1 FOR UPDATE`,
        [tradeId],
      );
      const trade = rows[0];
      if (!trade) throw new NotFoundException('Trade not found');
      const timer = name === 'review_ended' || name === 'deadline_missed';
      if (!canMove(name, trade.state, actor)) {
        if (actor === 'system') return null;
        throw new ConflictException(`This trade is ${trade.state.replaceAll('_', ' ')}`);
      }
      if (timer && !trade.deadlinePassed) return null;
      // The sweeper may be seconds behind: a deadline counts from the moment it passes.
      if (actor === 'seller' || actor === 'buyer') {
        if (trade.deadlinePassed && name !== 'approve')
          throw new ConflictException('The deadline for this has passed');
      }
      if (name === 'request_changes' && trade.revisionsLeft < 1)
        throw new ConflictException('All the changes included in the price have been used');

      const to = MOVES[name].to;
      const minutes = this.deadlineMinutes(trade, to);
      const { rows: changed } = await tx.query<Trade>(
        `UPDATE trades SET state = $2::varchar,
           deliver_by = CASE WHEN $2::varchar = 'in_progress' THEN now() + $3 * interval '1 minute' END,
           review_until = CASE WHEN $2::varchar = 'reviewing' THEN now() + $3 * interval '1 minute' END,
           revisions_left = revisions_left - $4,
           refund_amount = $5,
           announced_at = CASE WHEN $2::varchar IN ('completed', 'refunded') THEN now() END,
           version = version + 1, updated_at = now()
         WHERE id = $1 RETURNING ${COLUMNS}`,
        [
          trade.id,
          to,
          minutes,
          name === 'request_changes' ? 1 : 0,
          to === 'refunded' ? trade.amount : (options.refundAmount ?? 0),
        ],
      );
      await this.record(tx, trade.id, trade.state, to, actor, name, options.note);
      await options.within?.(tx, changed[0]);
      const type = EVENTS[name];
      if (type) await this.stage(tx, type, changed[0], name);
      return changed[0];
    });
  }

  private deadlineMinutes(trade: Trade, to: Trade['state']): number | null {
    if (to === 'in_progress')
      return this.config.deliveryMinutes ?? (trade.deliveryDays ?? 1) * 24 * 60;
    if (to === 'reviewing')
      return trade.type === 'commission'
        ? this.config.commissionReviewMinutes
        : this.config.assetReviewMinutes;
    return null;
  }

  private record(
    tx: Tx,
    tradeId: string,
    from: Trade['state'] | null,
    to: Trade['state'],
    actor: TradeActor,
    reason: TradeEvent['reason'],
    note?: string,
  ) {
    return tx.query(
      `INSERT INTO trade_events (trade_id, from_state, to_state, actor, reason, note)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [tradeId, from, to, actor, reason, note || null],
    );
  }

  // ---------------- following orders and payments ----------------

  /** One trade per order line. Safe to run again: existing trades are left alone. */
  async createForOrder(orderId: string) {
    const order = await this.orders.get(orderId);
    await this.tx(async (tx) => {
      for (const s of order.sellers) {
        const commission = s.line.listingType === 'commission';
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO trades (reference, order_id, order_number, seller_order_id, product_id, title,
             image, quantity, type, buyer_id, buyer_name, store_id, store_name, amount, currency,
             brief, delivery_days, revisions_left)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (seller_order_id) DO NOTHING RETURNING id`,
          [
            `AR${randomInt(10 ** 9, 10 ** 10)}`,
            order.id,
            order.number,
            s.sellerOrderId,
            s.line.productId,
            s.line.title,
            s.line.image,
            s.line.quantity,
            s.line.listingType,
            order.buyerId,
            order.buyerName,
            s.storeId,
            s.storeName,
            s.total,
            order.currency,
            commission ? order.brief : null,
            s.line.deliveryDays,
            s.line.revisions ?? 0,
          ],
        );
        if (rows[0]) await this.record(tx, rows[0].id, null, 'awaiting_payment', 'buyer', 'placed');
      }
    });
    return this.db.select().from(trades).where(eq(trades.orderId, orderId));
  }

  /** Paid: a commission starts, and a ready-made asset goes straight to the buyer's check. */
  async fundOrder(orderId: string) {
    for (const t of await this.createForOrder(orderId))
      await this.move(t.id, t.type === 'commission' ? 'fund_commission' : 'fund_asset', 'system');
  }

  async cancelOrder(orderId: string) {
    const list = await this.db.select().from(trades).where(eq(trades.orderId, orderId));
    for (const t of list) await this.move(t.id, 'cancel', 'system');
  }

  /** Reads the actual move reason recorded in `trade_events` for the trade's terminal state. */
  private async terminalReason(
    tx: Tx,
    tradeId: string,
    state: 'completed' | 'refunded',
  ): Promise<MoveName> {
    const { rows } = await tx.query<{ reason: MoveName }>(
      `SELECT reason FROM trade_events WHERE trade_id = $1 AND to_state = $2 ORDER BY id DESC LIMIT 1`,
      [tradeId, state],
    );
    return rows[0]?.reason ?? (state === 'completed' ? 'approve' : 'decide_buyer');
  }

  /** Payments confirmed that the money reached the creator or went back to the buyer. */
  async settle(sellerOrderId: string, by: 'payout' | 'refund') {
    await this.tx(async (tx) => {
      const targetState = by === 'payout' ? 'completed' : 'refunded';
      const { rows } = await tx.query<Trade>(
        `UPDATE trades SET settled_at = now(), updated_at = now()
         WHERE seller_order_id = $1 AND state = $2 AND settled_at IS NULL RETURNING ${COLUMNS}`,
        [sellerOrderId, targetState],
      );
      if (rows[0]) {
        const reason = await this.terminalReason(tx, rows[0].id, targetState);
        await this.stage(tx, 'trade.settled', rows[0], reason);
      }
    });
  }

  // ---------------- reading ----------------

  private role(trade: Trade, user: AuthUser): 'buyer' | 'seller' | 'admin' {
    if (trade.buyerId === user.sub) return 'buyer';
    if (user.storeId && trade.storeId === user.storeId) return 'seller';
    if (user.roles.includes('admin')) return 'admin';
    throw new ForbiddenException();
  }

  private async load(id: string) {
    const [trade] = await this.db.select().from(trades).where(eq(trades.id, id));
    if (!trade) throw new NotFoundException('Trade not found');
    return trade;
  }

  async forUser(id: string, user: AuthUser) {
    const trade = await this.load(id);
    return { trade, role: this.role(trade, user) };
  }

  private timeline(tradeId: string) {
    return this.db
      .select()
      .from(tradeEvents)
      .where(eq(tradeEvents.tradeId, tradeId))
      .orderBy(asc(tradeEvents.id));
  }

  async detail(id: string, user: AuthUser) {
    const { trade, role } = await this.forUser(id, user);
    const [events, [dispute]] = await Promise.all([
      this.timeline(id),
      this.db.select({ id: disputes.id }).from(disputes).where(eq(disputes.tradeId, id)),
    ]);
    const allowed = (['deliver', 'request_changes', 'approve', 'dispute'] as const).filter(
      (m) => canMove(m, trade.state, role) && (m !== 'request_changes' || trade.revisionsLeft > 0),
    );
    return { ...trade, viewerRole: role, allowed, disputeId: dispute?.id ?? null, events };
  }

  list(user: AuthUser, as: 'buyer' | 'seller') {
    if (as === 'seller' && !user.storeId) return [];
    return this.db
      .select()
      .from(trades)
      .where(as === 'seller' ? eq(trades.storeId, user.storeId!) : eq(trades.buyerId, user.sub))
      .orderBy(desc(trades.updatedAt))
      .limit(200);
  }

  async forOrder(orderId: string, user: AuthUser) {
    const list = await this.db.select().from(trades).where(eq(trades.orderId, orderId));
    return list.filter(
      (t) =>
        t.buyerId === user.sub ||
        (user.storeId && t.storeId === user.storeId) ||
        user.roles.includes('admin'),
    );
  }

  /** Public status page: nothing about the buyer, and nothing anyone wrote. */
  async track(reference: string) {
    const [trade] = await this.db
      .select()
      .from(trades)
      .where(eq(trades.reference, reference.toUpperCase()));
    if (!trade) throw new NotFoundException('Unknown number');
    const events = await this.timeline(trade.id);
    return {
      reference: trade.reference,
      storeName: trade.storeName,
      state: trade.state,
      deadline: trade.deliverBy ?? trade.reviewUntil,
      events: events.map((e) => ({ reason: e.reason, state: e.toState, actor: e.actor, at: e.at })),
    };
  }

  // ---------------- people ----------------

  /** Files come with Phase 3: for now the creator says what is ready. */
  async act(
    id: string,
    user: AuthUser,
    name: 'deliver' | 'request_changes' | 'approve',
    note?: string,
  ) {
    const { role } = await this.forUser(id, user);
    if (!MOVES[name].by.includes(role)) throw new ForbiddenException();
    if (name !== 'approve' && !note?.trim())
      throw new BadRequestException('Write a short message for the other side');
    await this.move(id, name, role, { note: note?.trim() });
    return this.detail(id, user);
  }

  // ---------------- sweeper ----------------

  /** Applies every deadline that has passed. They live in the database, so restarts lose none. */
  async applyTimers() {
    const { rows } = await this.pool.query<{ id: string; state: Trade['state'] }>(
      `SELECT id, state FROM trades
       WHERE (state = 'in_progress' AND deliver_by <= now())
          OR (state = 'reviewing' AND review_until <= now())
       ORDER BY coalesce(deliver_by, review_until) LIMIT 100`,
    );
    let applied = 0;
    for (const t of rows) {
      const done = await this.move(
        t.id,
        t.state === 'in_progress' ? 'deadline_missed' : 'review_ended',
        'system',
      );
      if (done) applied += 1;
    }
    return applied;
  }

  /**
   * Events can be lost when a server stops at the wrong moment. If payments has not confirmed,
   * say it again: payments pays or refunds once, however often it is told.
   */
  async remindPayments(afterSeconds = 120) {
    return this.tx(async (tx) => {
      const { rows } = await tx.query<Trade>(
        `UPDATE trades SET announced_at = now()
         WHERE state IN ('completed', 'refunded') AND settled_at IS NULL
           AND announced_at < now() - $1 * interval '1 second' RETURNING ${COLUMNS}`,
        [afterSeconds],
      );
      for (const t of rows) {
        const paid = t.state === 'completed';
        const reason = await this.terminalReason(tx, t.id, paid ? 'completed' : 'refunded');
        await this.stage(tx, paid ? 'trade.completed' : 'trade.refund_due', t, reason, true);
      }
      return rows.length;
    });
  }

  /** The same protection for the other direction: ask orders about trades still unpaid. */
  async checkUnpaid(afterSeconds = 300) {
    const { rows } = await this.pool.query<{ orderId: string }>(
      `WITH due AS (
         SELECT id FROM trades
         WHERE state = 'awaiting_payment' AND updated_at < now() - $1 * interval '1 second'
         ORDER BY updated_at ASC
         LIMIT 100
       )
       UPDATE trades SET updated_at = now()
       WHERE id IN (SELECT id FROM due)
       RETURNING order_id AS "orderId"`,
      [afterSeconds],
    );
    for (const orderId of new Set(rows.map((r) => r.orderId))) {
      try {
        const { status } = await this.orders.get(orderId);
        if (status === 'cancelled' || status === 'refunded') await this.cancelOrder(orderId);
        else if (status !== 'pending_payment') await this.fundOrder(orderId);
      } catch (error) {
        this.logger.warn(`checkUnpaid skipped order ${orderId}: ${String(error)}`);
      }
    }
  }
}
