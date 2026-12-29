import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { EventPayloads } from '@arcedia/contracts';
import { EventBus, stageEvent, type AuthUser } from '@arcedia/service-kit';
import { CONFIG, type TradesConfig } from '../config.js';
import { DB, type Database } from '../db/database.module.js';
import { disputeMessages, disputes, type Dispute } from '../db/schema.js';
import { TradesService } from '../trades/trades.service.js';

type Resolution = EventPayloads['dispute.resolved']['resolution'];

/**
 * A buyer reports a problem while the money is still held. That freezes the trade: its timers
 * stop and nobody is paid. The creator can accept (refund) or reject, and a rejected or
 * unanswered case goes to an admin. The decision ends the trade in the same transaction.
 */
@Injectable()
export class DisputesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CONFIG) private readonly config: TradesConfig,
    private readonly trades: TradesService,
    private readonly bus: EventBus,
  ) {}

  private async load(id: string) {
    const [dispute] = await this.db.select().from(disputes).where(eq(disputes.id, id));
    if (!dispute) throw new NotFoundException('Dispute not found');
    return dispute;
  }

  private role(dispute: Dispute, user: AuthUser): 'buyer' | 'seller' | 'admin' {
    if (dispute.buyerId === user.sub) return 'buyer';
    if (user.storeId && dispute.storeId === user.storeId) return 'seller';
    if (user.roles.includes('admin')) return 'admin';
    throw new ForbiddenException();
  }

  async open(
    user: AuthUser,
    input: { tradeId: string; reason: string; description: string; amount?: number },
  ) {
    const { trade, role } = await this.trades.forUser(input.tradeId, user);
    if (role !== 'buyer' && role !== 'seller') throw new ForbiddenException();
    const requested = Math.min(input.amount ?? trade.amount, trade.amount);
    const initialStatus = role === 'seller' ? 'escalated' : 'open';
    let id = '';
    await this.trades.move(trade.id, 'dispute', role, {
      note: input.description,
      within: async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO disputes (trade_id, order_id, seller_order_id, store_id, buyer_id, reason, description, requested_amount, max_amount, currency, status, seller_deadline)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() + $12 * interval '1 minute') RETURNING id`,
          [
            trade.id,
            trade.orderId,
            trade.sellerOrderId,
            trade.storeId,
            trade.buyerId,
            input.reason,
            input.description,
            requested,
            trade.amount,
            trade.currency,
            initialStatus,
            this.config.sellerResponseMinutes,
          ],
        );
        id = rows[0].id;
        await tx.query(
          `INSERT INTO dispute_messages (dispute_id, author_id, author_role, text) VALUES ($1,$2,$3,$4)`,
          [id, user.sub, role, input.description],
        );
        await stageEvent(
          tx,
          this.bus.build(
            'dispute.opened',
            {
              disputeId: id,
              orderId: trade.orderId,
              sellerOrderId: trade.sellerOrderId,
              storeId: trade.storeId,
            },
            trade.orderId,
          ),
        );
      },
    });
    return this.detail(id, user);
  }

  async detail(id: string, user: AuthUser) {
    const dispute = await this.load(id);
    const role = this.role(dispute, user);
    const messages = await this.db
      .select()
      .from(disputeMessages)
      .where(eq(disputeMessages.disputeId, id))
      .orderBy(asc(disputeMessages.id));
    return { ...dispute, viewerRole: role, messages };
  }

  list(user: AuthUser, as: 'buyer' | 'seller') {
    if (as === 'seller' && !user.storeId) return Promise.resolve([]);
    const filter =
      as === 'seller' ? eq(disputes.storeId, user.storeId!) : eq(disputes.buyerId, user.sub);
    return this.db
      .select()
      .from(disputes)
      .where(filter)
      .orderBy(desc(disputes.updatedAt))
      .limit(100);
  }

  adminList() {
    return this.db.select().from(disputes).orderBy(desc(disputes.updatedAt)).limit(100);
  }

  async message(id: string, user: AuthUser, text: string) {
    const dispute = await this.load(id);
    const role = this.role(dispute, user);
    if (dispute.status === 'resolved') throw new BadRequestException('This case is closed');
    await this.db.transaction(async (tx) => {
      await tx
        .insert(disputeMessages)
        .values({ disputeId: id, authorId: user.sub, authorRole: role, text });
      await tx.update(disputes).set({ updatedAt: new Date() }).where(eq(disputes.id, id));
    });
    return this.detail(id, user);
  }

  async sellerRespond(id: string, user: AuthUser, action: 'accept' | 'reject', text: string) {
    const dispute = await this.load(id);
    if (this.role(dispute, user) !== 'seller') throw new ForbiddenException();
    if (dispute.status !== 'open')
      throw new BadRequestException('The seller can only answer open cases');
    if (dispute.sellerDeadline.getTime() <= Date.now()) {
      throw new ConflictException('The seller response deadline has passed');
    }
    if (action === 'accept') {
      const resolution: Resolution =
        dispute.requestedAmount >= dispute.maxAmount ? 'refund' : 'partial_refund';
      return this.resolve(
        dispute,
        resolution,
        dispute.requestedAmount,
        user,
        'seller',
        text || 'The seller accepted the refund',
      );
    }
    await this.db.transaction(async (tx) => {
      const changed = await tx
        .update(disputes)
        .set({ status: 'seller_rejected', updatedAt: new Date() })
        .where(
          and(
            eq(disputes.id, id),
            eq(disputes.status, 'open'),
            gt(disputes.sellerDeadline, sql`now()`),
          ),
        )
        .returning({ id: disputes.id });
      if (!changed.length) throw new ConflictException('This case has already moved on');
      await tx.insert(disputeMessages).values({
        disputeId: id,
        authorId: user.sub,
        authorRole: 'seller',
        text: text || 'The seller rejected the request',
      });
    });
    return this.detail(id, user);
  }

  async escalate(id: string, user: AuthUser) {
    const dispute = await this.load(id);
    if (this.role(dispute, user) !== 'buyer') throw new ForbiddenException();
    if (!['open', 'seller_rejected'].includes(dispute.status))
      throw new BadRequestException('Cannot escalate this case');
    await this.db.transaction(async (tx) => {
      const changed = await tx
        .update(disputes)
        .set({ status: 'escalated', updatedAt: new Date() })
        .where(and(eq(disputes.id, id), inArray(disputes.status, ['open', 'seller_rejected'])))
        .returning({ id: disputes.id });
      if (!changed.length) throw new ConflictException('This case has already moved on');
      await tx
        .insert(disputeMessages)
        .values({ disputeId: id, authorRole: 'system', text: 'Case escalated to Arcedia' });
    });
    return this.detail(id, user);
  }

  async adminResolve(
    id: string,
    user: AuthUser,
    resolution: Resolution,
    amount: number,
    text: string,
  ) {
    const dispute = await this.load(id);
    if (dispute.status === 'resolved') throw new BadRequestException('Already resolved');
    const refund =
      resolution === 'rejected'
        ? 0
        : resolution === 'refund'
          ? dispute.maxAmount
          : Math.min(amount, dispute.maxAmount);
    if (resolution === 'partial_refund' && refund <= 0)
      throw new BadRequestException('Partial refunds need an amount');
    // Refunding the whole price is a full refund, whichever button was pressed.
    const final = refund >= dispute.maxAmount ? 'refund' : resolution;
    return this.resolve(
      dispute,
      final,
      refund,
      user,
      'admin',
      text || `Resolved by Arcedia: ${final.replaceAll('_', ' ')}`,
    );
  }

  private async resolve(
    dispute: Dispute,
    resolution: Resolution,
    refundAmount: number,
    user: AuthUser,
    role: 'seller' | 'admin',
    text: string,
  ) {
    const move = resolution === 'refund' ? 'decide_buyer' : 'decide_creator';
    // A creator may answer only an open case; an admin settles any case that is not settled.
    const from = role === 'seller' ? ['open'] : ['open', 'seller_rejected', 'escalated'];
    await this.trades.move(dispute.tradeId, move, role, {
      note: text,
      refundAmount,
      within: async (tx) => {
        const { rowCount } = await tx.query(
          `UPDATE disputes SET status = 'resolved', resolution = $2, refund_amount = $3, resolved_at = now(), updated_at = now()
           WHERE id = $1 AND status = ANY($4) AND ($5 <> 'seller' OR seller_deadline > now())`,
          [dispute.id, resolution, refundAmount, from, role],
        );
        if (!rowCount) throw new ConflictException('This case has already moved on');
        await tx.query(
          `INSERT INTO dispute_messages (dispute_id, author_id, author_role, text) VALUES ($1,$2,$3,$4)`,
          [dispute.id, user.sub, role, text],
        );
        await stageEvent(
          tx,
          this.bus.build(
            'dispute.resolved',
            {
              disputeId: dispute.id,
              orderId: dispute.orderId,
              sellerOrderId: dispute.sellerOrderId,
              resolution,
              refundAmount,
              currency: dispute.currency,
            },
            dispute.orderId,
          ),
        );
      },
    });
    return this.detail(dispute.id, user);
  }

  /** Sellers who never answer lose the chance to: the case goes to an admin. */
  async escalateOverdue() {
    return this.db.transaction(async (tx) => {
      const overdue = await tx
        .update(disputes)
        .set({ status: 'escalated', updatedAt: new Date() })
        .where(and(eq(disputes.status, 'open'), lte(disputes.sellerDeadline, sql`now()`)))
        .returning({ id: disputes.id });
      if (overdue.length) {
        await tx.insert(disputeMessages).values(
          overdue.map((d) => ({
            disputeId: d.id,
            authorRole: 'system' as const,
            text: 'The seller did not answer in time; escalated to Arcedia',
          })),
        );
      }
      return overdue.length;
    });
  }
}
