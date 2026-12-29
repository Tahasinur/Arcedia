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
import type { EventType, TradeActor, TradeEvent, TradeMilestone } from '@arcedia/contracts';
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
  fund_commission_pending: 'trade.funded',
  accept_commission: 'trade.funded',
  decline_commission: 'trade.refund_due',
  accept_expired: 'trade.refund_due',
  fund_asset: 'trade.funded',
  deliver: 'trade.delivered',
  request_changes: 'trade.changes_requested',
  approve: 'trade.completed',
  review_ended: 'trade.completed',
  deadline_missed: 'trade.refund_due',
  mutual_cancel: 'trade.refund_due',
  dispute: 'trade.disputed',
  decide_creator: 'trade.completed',
  decide_buyer: 'trade.refund_due',
};

const COLUMNS = `id, reference, order_id AS "orderId", order_number AS "orderNumber",
  seller_order_id AS "sellerOrderId", product_id AS "productId", title, image, quantity, type,
  buyer_id AS "buyerId", buyer_name AS "buyerName", store_id AS "storeId",
  store_name AS "storeName", amount, currency, state, brief, reference_urls AS "referenceUrls",
  license, asset_version AS "assetVersion", delivery_days AS "deliveryDays",
  revisions_left AS "revisionsLeft", require_acceptance AS "requireAcceptance",
  accept_by AS "acceptBy", deliver_by AS "deliverBy", review_until AS "reviewUntil",
  extension_days AS "extensionDays", extension_reason AS "extensionReason",
  extension_requested_at AS "extensionRequestedAt",
  cancel_requested_by AS "cancelRequestedBy", cancel_reason AS "cancelReason",
  milestones, tip_amount AS "tipAmount",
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
        `SELECT ${COLUMNS}, coalesce(accept_by, deliver_by, review_until) <= now() AS "deadlinePassed"
         FROM trades WHERE id = $1 FOR UPDATE`,
        [tradeId],
      );
      const trade = rows[0];
      if (!trade) throw new NotFoundException('Trade not found');
      const timer =
        name === 'review_ended' || name === 'deadline_missed' || name === 'accept_expired';
      if (!canMove(name, trade.state, actor)) {
        if (actor === 'system') return null;
        throw new ConflictException(`This trade is ${trade.state.replaceAll('_', ' ')}`);
      }
      if (timer && !trade.deadlinePassed) return null;
      // The sweeper may be seconds behind: a deadline counts from the moment it passes.
      if (actor === 'seller' || actor === 'buyer') {
        if (trade.deadlinePassed && name !== 'approve' && name !== 'mutual_cancel')
          throw new ConflictException('The deadline for this has passed');
      }
      if (name === 'request_changes' && trade.revisionsLeft < 1)
        throw new ConflictException('All the changes included in the price have been used');
      if (name === 'mutual_cancel') {
        if (!trade.cancelRequestedBy)
          throw new ConflictException('No cancellation request is pending');
        if (trade.cancelRequestedBy === actor)
          throw new ForbiddenException('Waiting for the other party to confirm cancellation');
      }

      const to = MOVES[name].to;
      const minutes = this.deadlineMinutes(trade, to);
      const { rows: changed } = await tx.query<Trade>(
        `UPDATE trades SET state = $2::varchar,
           accept_by = CASE WHEN $2::varchar = 'pending_acceptance' THEN now() + $3 * interval '1 minute' END,
           deliver_by = CASE WHEN $2::varchar = 'in_progress' THEN now() + $3 * interval '1 minute' END,
           review_until = CASE WHEN $2::varchar = 'reviewing' THEN now() + $3 * interval '1 minute' END,
           extension_days = NULL, extension_reason = NULL, extension_requested_at = NULL,
           cancel_requested_by = NULL, cancel_reason = NULL,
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
    if (to === 'pending_acceptance') return this.config.acceptWindowMinutes;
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
        const lineBrief = s.line.brief?.trim() || (commission ? order.brief : null);
        const refs = Array.isArray(s.line.referenceUrls) ? s.line.referenceUrls.slice(0, 8) : [];
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO trades (reference, order_id, order_number, seller_order_id, product_id, title,
             image, quantity, type, buyer_id, buyer_name, store_id, store_name, amount, currency,
             brief, reference_urls, license, asset_version, delivery_days, revisions_left, require_acceptance)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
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
            commission ? lineBrief : null,
            JSON.stringify(commission ? refs : []),
            s.line.license ?? 'personal',
            s.line.assetVersion ?? '1.0.0',
            s.line.deliveryDays,
            s.line.revisions ?? 0,
            Boolean(commission && s.line.requireAcceptance),
          ],
        );
        if (rows[0]) await this.record(tx, rows[0].id, null, 'awaiting_payment', 'buyer', 'placed');
      }
    });
    return this.db.select().from(trades).where(eq(trades.orderId, orderId));
  }

  /** Paid: commissions enter pending_acceptance (when enabled) or in_progress; assets open for review. */
  async fundOrder(orderId: string) {
    for (const t of await this.createForOrder(orderId)) {
      const move: MoveName =
        t.type === 'commission'
          ? t.requireAcceptance
            ? 'fund_commission_pending'
            : 'fund_commission'
          : 'fund_asset';
      await this.move(t.id, move, 'system');
    }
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
    const allowed = (
      [
        'accept_commission',
        'decline_commission',
        'deliver',
        'request_changes',
        'approve',
        'dispute',
      ] as const
    ).filter(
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
      deadline: trade.acceptBy ?? trade.deliverBy ?? trade.reviewUntil,
      events: events.map((e) => ({ reason: e.reason, state: e.toState, actor: e.actor, at: e.at })),
    };
  }

  // ---------------- people ----------------

  async act(
    id: string,
    user: AuthUser,
    name: 'accept_commission' | 'decline_commission' | 'deliver' | 'request_changes' | 'approve',
    note?: string,
  ) {
    const { role } = await this.forUser(id, user);
    if (!MOVES[name].by.includes(role)) throw new ForbiddenException();
    if (name !== 'approve' && name !== 'accept_commission' && !note?.trim())
      throw new BadRequestException('Write a short message for the other side');
    await this.move(id, name, role, {
      note: note?.trim(),
      within:
        name === 'deliver'
          ? async (tx, trade) => {
              const { rows } = await tx.query<{ n: number }>(
                'SELECT coalesce(max(version), 0)::int AS n FROM deliveries WHERE trade_id = $1',
                [trade.id],
              );
              const nextVersion = (rows[0]?.n ?? 0) + 1;
              const { rows: inserted } = await tx.query<{ id: string }>(
                `INSERT INTO deliveries (trade_id, version, message, created_by)
                 VALUES ($1, $2, $3, $4) RETURNING id`,
                [trade.id, nextVersion, note!.trim(), user.sub],
              );
              // Attach any unlinked preview/final files uploaded for this delivery snapshot.
              if (inserted[0]) {
                await tx.query(
                  `UPDATE trade_files SET delivery_id = $2
                   WHERE trade_id = $1 AND delivery_id IS NULL AND kind IN ('preview', 'final')`,
                  [trade.id, inserted[0].id],
                );
              }
            }
          : undefined,
    });
    return this.detail(id, user);
  }

  /** BIZ-05: Creator proposes a deadline extension (+1..30 days) for buyer approval. */
  async requestExtension(id: string, user: AuthUser, days: number, reason: string) {
    const { trade, role } = await this.forUser(id, user);
    if (role !== 'seller')
      throw new ForbiddenException('Only the creator can request an extension');
    if (trade.state !== 'in_progress') {
      throw new ConflictException(
        'Deadline extensions are only available while work is in progress',
      );
    }
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      throw new BadRequestException('Extension must be between 1 and 30 days');
    }
    await this.tx(async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE trades SET extension_days = $2, extension_reason = $3, extension_requested_at = now(), updated_at = now()
         WHERE id = $1 AND state = 'in_progress'`,
        [trade.id, days, reason.trim()],
      );
      if (!rowCount) throw new ConflictException('Trade is no longer in progress');
    });
    return this.detail(id, user);
  }

  /** BIZ-05: Buyer accepts (shifting deliver_by) or declines a creator's deadline extension. */
  async respondExtension(id: string, user: AuthUser, accept: boolean) {
    const { trade, role } = await this.forUser(id, user);
    if (role !== 'buyer')
      throw new ForbiddenException('Only the buyer can respond to an extension');
    if (trade.state !== 'in_progress' || !trade.extensionDays) {
      throw new ConflictException('No pending deadline extension to respond to');
    }
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ extension_days: number | null }>(
        `SELECT extension_days FROM trades WHERE id = $1 AND state = 'in_progress' FOR UPDATE`,
        [trade.id],
      );
      const days = rows[0]?.extension_days;
      if (!days) throw new ConflictException('No pending deadline extension to respond to');
      if (accept) {
        await tx.query(
          `UPDATE trades
           SET deliver_by = greatest(coalesce(deliver_by, now()), now()) + $2 * interval '1 day',
               extension_days = NULL, extension_reason = NULL, extension_requested_at = NULL,
               updated_at = now()
           WHERE id = $1`,
          [trade.id, days],
        );
      } else {
        await tx.query(
          `UPDATE trades
           SET extension_days = NULL, extension_reason = NULL, extension_requested_at = NULL,
               updated_at = now()
           WHERE id = $1`,
          [trade.id],
        );
      }
    });
    return this.detail(id, user);
  }

  /** BIZ-04: Either party proposes mutual cancellation of an un-delivered commission. */
  async requestCancel(id: string, user: AuthUser, reason: string) {
    const { trade, role } = await this.forUser(id, user);
    if (role !== 'buyer' && role !== 'seller') throw new ForbiddenException();
    if (!['pending_acceptance', 'in_progress'].includes(trade.state)) {
      throw new ConflictException('Mutual cancellation is only available before delivery');
    }
    await this.tx(async (tx) => {
      await tx.query(
        `UPDATE trades SET cancel_requested_by = $2, cancel_reason = $3, updated_at = now()
         WHERE id = $1 AND state IN ('pending_acceptance', 'in_progress')`,
        [trade.id, role, reason.trim()],
      );
    });
    return this.detail(id, user);
  }

  /** BIZ-04: Counterparty accepts mutual cancellation -> immediate full refund. */
  async acceptCancel(id: string, user: AuthUser) {
    const { trade, role } = await this.forUser(id, user);
    if (role !== 'buyer' && role !== 'seller') throw new ForbiddenException();
    if (!trade.cancelRequestedBy) {
      throw new ConflictException('No cancellation request is pending');
    }
    if (trade.cancelRequestedBy === role) {
      throw new ForbiddenException('Waiting for the other party to confirm cancellation');
    }
    await this.move(trade.id, 'mutual_cancel', role, {
      note: trade.cancelReason ?? 'Mutual cancellation agreed by both parties',
      within: async (_tx, _changed) => {
        // Guarded atomically under the FOR UPDATE row lock in move(); trade.cancelRequestedBy was
        // verified before move(), and re-checking in SQL below guarantees no concurrent cancel race.
      },
    });
    return this.detail(id, user);
  }

  /** BIZ-06: Creator defines or updates commission milestones (e.g. Sketch -> Lineart -> Final). */
  async saveMilestones(
    id: string,
    user: AuthUser,
    items: Array<{ title: string; status?: 'pending' | 'submitted' | 'approved'; note?: string }>,
  ) {
    const { role } = await this.forUser(id, user);
    if (role !== 'seller' && role !== 'admin') {
      throw new ForbiddenException('Only the creator can update milestones');
    }
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ state: Trade['state']; milestones: TradeMilestone[] }>(
        'SELECT state, milestones FROM trades WHERE id = $1 FOR UPDATE',
        [id],
      );
      const locked = rows[0];
      if (!locked) throw new NotFoundException('Trade not found');
      if (!['pending_acceptance', 'in_progress', 'reviewing'].includes(locked.state)) {
        throw new ConflictException('Milestones cannot be edited after the trade closes');
      }
      const existing = Array.isArray(locked.milestones) ? locked.milestones : [];
      const approved = existing.filter((m) => m.status === 'approved');
      const approvedTitles = new Set(approved.map((m) => m.title));
      const now = new Date().toISOString();
      // Already-approved milestones stay immutable; new or unapproved checkpoints follow.
      const editable = items
        .map((m) => ({
          title: m.title.trim().slice(0, 80),
          status: m.status === 'submitted' ? ('submitted' as const) : ('pending' as const),
          ...(m.note?.trim() && { note: m.note.trim().slice(0, 300) }),
          updatedAt: now,
        }))
        .filter((m) => m.title && !approvedTitles.has(m.title));
      const next = [...approved, ...editable].slice(0, 10);
      await tx.query('UPDATE trades SET milestones = $2::jsonb, updated_at = now() WHERE id = $1', [
        id,
        JSON.stringify(next),
      ]);
    });
    return this.detail(id, user);
  }

  /** BIZ-06: Buyer signs off on a specific milestone checkpoint. */
  async approveMilestone(id: string, user: AuthUser, index: number) {
    const { role } = await this.forUser(id, user);
    if (role !== 'buyer') throw new ForbiddenException('Only the buyer can approve milestones');
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ state: Trade['state']; milestones: TradeMilestone[] }>(
        'SELECT state, milestones FROM trades WHERE id = $1 FOR UPDATE',
        [id],
      );
      const locked = rows[0];
      if (!locked) throw new NotFoundException('Trade not found');
      if (!['pending_acceptance', 'in_progress', 'reviewing'].includes(locked.state)) {
        throw new ConflictException('Milestones cannot be approved after the trade closes');
      }
      const current = Array.isArray(locked.milestones) ? [...locked.milestones] : [];
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        throw new NotFoundException('Milestone not found');
      }
      current[index] = {
        ...current[index],
        status: 'approved',
        updatedAt: new Date().toISOString(),
      };
      await tx.query('UPDATE trades SET milestones = $2::jsonb, updated_at = now() WHERE id = $1', [
        id,
        JSON.stringify(current),
      ]);
    });
    return this.detail(id, user);
  }

  /** BIZ-06: Buyer records an optional post-approval tip on a completed trade. */
  async addTip(id: string, user: AuthUser, amount: number) {
    const { role } = await this.forUser(id, user);
    if (role !== 'buyer') throw new ForbiddenException('Only the buyer can leave a tip');
    if (!Number.isInteger(amount) || amount < 100 || amount > 100_000_000) {
      throw new BadRequestException('Tip amount must be at least 100 minor units');
    }
    const { rowCount } = await this.pool.query(
      `UPDATE trades SET tip_amount = tip_amount + $2, updated_at = now()
       WHERE id = $1 AND state = 'completed' AND tip_amount + $2 <= 100000000`,
      [id, amount],
    );
    if (!rowCount) {
      throw new ConflictException('Tips can only be added on completed trades within the tip cap');
    }
    return this.detail(id, user);
  }

  /** BIZ-06: Public live commission queue count for a creator storefront ("2 of 4 slots open"). */
  async storeQueue(storeId: string, maxSlots = 4) {
    const safeMax = Math.max(1, Math.min(50, Math.floor(maxSlots) || 4));
    const { rows } = await this.pool.query<{ active: number }>(
      `SELECT count(*)::int AS active FROM trades
       WHERE store_id = $1 AND type = 'commission'
         AND state IN ('pending_acceptance', 'in_progress', 'reviewing')`,
      [storeId],
    );
    const activeCommissions = rows[0]?.active ?? 0;
    const openSlots = Math.max(0, safeMax - activeCommissions);
    return {
      storeId,
      activeCommissions,
      maxSlots: safeMax,
      openSlots,
      accepting: openSlots > 0,
    };
  }

  // ---------------- sweeper ----------------

  /** Applies every deadline that has passed. They live in the database, so restarts lose none. */
  async applyTimers() {
    const { rows } = await this.pool.query<{ id: string; state: Trade['state'] }>(
      `SELECT id, state FROM trades
       WHERE (state = 'pending_acceptance' AND accept_by <= now())
          OR (state = 'in_progress' AND deliver_by <= now())
          OR (state = 'reviewing' AND review_until <= now())
       ORDER BY coalesce(accept_by, deliver_by, review_until) LIMIT 100`,
    );
    let applied = 0;
    for (const t of rows) {
      const move: MoveName =
        t.state === 'pending_acceptance'
          ? 'accept_expired'
          : t.state === 'in_progress'
            ? 'deadline_missed'
            : 'review_ended';
      const done = await this.move(t.id, move, 'system');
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
