import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type pg from 'pg';
import { convert, type Currency, type EventPayloads, type EventType } from '@arcedia/contracts';
import { EventBus, stageEvent, type AuthUser } from '@arcedia/service-kit';
import { OrdersClient } from '../clients/orders.client.js';
import { CONFIG, type PaymentsConfig } from '../config.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import {
  chargebacks,
  connectedAccounts,
  payments,
  refunds,
  transfers,
  type KycStatus,
  type Payment,
  type PayoutMethod,
  type Refund,
  type TaxFormType,
  type Transfer,
} from '../db/schema.js';
import { simulateCharge } from '../providers/mock.provider.js';
import { PaymentProvider } from '../providers/payment-provider.js';
import { SslCommerzProvider, type BdtChannel } from '../providers/sslcommerz.provider.js';

type Tx = pg.PoolClient;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: PaymentsConfig,
    private readonly provider: PaymentProvider,
    private readonly sslcommerz: SslCommerzProvider,
    private readonly orders: OrdersClient,
    private readonly bus: EventBus,
  ) {}

  private async tx<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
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

  private stage<T extends EventType>(tx: Tx, type: T, data: EventPayloads[T], orderId: string) {
    return stageEvent(tx, this.bus.build(type, data, orderId));
  }

  private view(p: Payment, clientSecret: string | null = null) {
    return {
      id: p.id,
      orderId: p.orderId,
      provider: p.provider,
      status: p.status,
      amount: p.amount,
      refunded: p.refunded,
      currency: p.currency,
      failureReason: p.failureReason,
      card: p.cardLast4 ? { brand: p.cardBrand, last4: p.cardLast4 } : null,
      clientSecret,
      publishableKey: this.provider.publishableKey,
    };
  }

  /** Creates (or resumes) the payment for an order the buyer placed. */
  async startPayment(orderId: string, user: AuthUser) {
    const order = await this.orders.get(orderId);
    if (order.buyerId !== user.sub) throw new ForbiddenException();
    const [existing] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
    if (existing && existing.status !== 'failed') {
      if (existing.status === 'requires_payment' && existing.provider === 'sslcommerz') {
        // Buyer switched back from SSLCommerz to card/Stripe: replace open SSLCommerz ref cleanly.
      } else {
        const secret =
          existing.status === 'requires_payment' && existing.providerRef
            ? await this.provider.clientSecret(existing.providerRef)
            : null;
        return this.view(existing, secret);
      }
    }
    if (order.status !== 'pending_payment') throw new ConflictException(`Order is ${order.status}`);

    // Free listings or 100%-discounted coupon orders settle immediately at $0 without a card charge.
    if (order.total === 0) {
      const freeRef = `free_${orderId.replace(/-/g, '').slice(0, 24)}`;
      const [created] = existing
        ? await this.db
            .update(payments)
            .set({
              provider: this.provider.name,
              providerRef: freeRef,
              amount: 0,
              status: 'requires_payment',
              failureReason: null,
              updatedAt: new Date(),
            })
            .where(eq(payments.id, existing.id))
            .returning()
        : await this.db
            .insert(payments)
            .values({
              orderId,
              buyerId: user.sub,
              provider: this.provider.name,
              providerRef: freeRef,
              amount: 0,
              currency: order.currency,
            })
            .onConflictDoNothing({ target: payments.orderId })
            .returning();
      const target =
        created ?? (await this.db.select().from(payments).where(eq(payments.orderId, orderId)))[0];
      if (target?.providerRef)
        await this.succeed(target.providerRef, { brand: 'free', last4: '0000' });
      const [done] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
      return this.view(done, null);
    }

    const intent = await this.provider.createIntent({
      orderId,
      amount: order.total,
      currency: order.currency,
      buyerEmail: order.buyerEmail,
    });
    let payment: Payment | undefined;
    if (existing) {
      [payment] = await this.db
        .update(payments)
        .set({
          provider: this.provider.name,
          status: 'requires_payment',
          providerRef: intent.ref,
          failureReason: null,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, existing.id))
        .returning();
    } else {
      [payment] = await this.db
        .insert(payments)
        .values({
          orderId,
          buyerId: user.sub,
          provider: this.provider.name,
          providerRef: intent.ref,
          amount: order.total,
          currency: order.currency,
        })
        .onConflictDoNothing({ target: payments.orderId })
        .returning();
      if (!payment) {
        const [winner] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
        if (!winner) throw new ConflictException('Payment already started');
        const secret =
          winner.status === 'requires_payment' &&
          winner.provider === this.provider.name &&
          winner.providerRef
            ? await this.provider.clientSecret(winner.providerRef)
            : null;
        return this.view(winner, secret);
      }
    }
    return this.view(payment, intent.clientSecret);
  }

  async status(orderId: string, user: AuthUser) {
    const [payment] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
    if (!payment) throw new NotFoundException();
    if (payment.buyerId !== user.sub && !user.roles.includes('admin'))
      throw new ForbiddenException();
    return this.view(payment);
  }

  /** Simulated processor: Stripe's test cards decide the result. */
  async confirmMock(
    paymentId: string,
    user: AuthUser,
    card: { number: string; expMonth: number; expYear: number; cvc: string },
  ) {
    if (this.provider.name !== 'mock') throw new BadRequestException('Use Stripe Elements to pay');
    const [payment] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
    if (!payment || payment.buyerId !== user.sub) throw new NotFoundException();
    if (payment.status !== 'requires_payment')
      throw new ConflictException(`Payment is ${payment.status}`);
    if (payment.provider !== 'mock') {
      throw new ConflictException(`Payment uses ${payment.provider}; start a card intent first`);
    }
    const outcome = simulateCharge(card);
    const last4 = card.number.replace(/\s+/g, '').slice(-4);
    if (outcome.ok) await this.succeed(payment.providerRef!, { brand: outcome.brand, last4 });
    else await this.fail(payment.providerRef!, outcome.reason, last4);
    const [updated] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
    return this.view(updated);
  }

  /**
   * Starts a Bangladesh BDT payment session via SSLCommerz (covering bKash, Nagad, Rocket, and
   * local BDT cards) (BIZ-07).
   */
  async initBdtPayment(orderId: string, channel: BdtChannel, user: AuthUser) {
    const order = await this.orders.get(orderId);
    if (order.buyerId !== user.sub) throw new ForbiddenException();
    if (order.currency !== 'BDT') {
      throw new BadRequestException('SSLCommerz / bKash is only available for BDT orders');
    }
    if (order.status !== 'pending_payment') throw new ConflictException(`Order is ${order.status}`);

    const [existing] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
    if (existing && existing.status === 'succeeded') {
      return {
        paymentId: existing.id,
        provider: existing.provider,
        channel,
        sessionKey: existing.providerRef,
        gatewayUrl: null,
        sandbox: this.sslcommerz.sandboxMode,
        status: existing.status,
      };
    }

    const tranId = `ssl_${orderId.replace(/-/g, '').slice(0, 20)}_${Date.now().toString(36)}`;
    const session = await this.sslcommerz.initSession({
      tranId,
      orderId,
      amountMinor: order.total,
      buyerName: user.name,
      buyerEmail: order.buyerEmail,
      channel,
    });

    if (existing && existing.provider === this.provider.name && existing.providerRef) {
      await this.provider.cancelIntent(existing.providerRef).catch(() => undefined);
    }

    let payment: Payment | undefined;
    if (existing) {
      [payment] = await this.db
        .update(payments)
        .set({
          provider: 'sslcommerz',
          providerRef: tranId,
          status: 'requires_payment',
          failureReason: null,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, existing.id))
        .returning();
    } else {
      [payment] = await this.db
        .insert(payments)
        .values({
          orderId,
          buyerId: user.sub,
          provider: 'sslcommerz',
          providerRef: tranId,
          amount: order.total,
          currency: 'BDT',
        })
        .onConflictDoNothing({ target: payments.orderId })
        .returning();
      if (!payment) {
        const [winner] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
        if (!winner) throw new ConflictException('Payment already started');
        return {
          paymentId: winner.id,
          provider: winner.provider,
          channel,
          sessionKey: winner.providerRef,
          gatewayUrl: session.gatewayUrl,
          sandbox: session.sandbox,
          status: winner.status,
        };
      }
    }
    return {
      paymentId: payment.id,
      provider: 'sslcommerz' as const,
      channel,
      sessionKey: session.sessionKey,
      gatewayUrl: session.gatewayUrl,
      sandbox: session.sandbox,
      status: payment.status,
    };
  }

  /** Completes a BDT SSLCommerz/bKash/Nagad sandbox transaction in test or demo environments. */
  async confirmBdtSandbox(
    paymentId: string,
    user: AuthUser,
    channel: BdtChannel,
    walletLast4 = '0170',
  ) {
    if (!this.sslcommerz.sandboxMode) {
      throw new ForbiddenException('BDT sandbox confirmation is disabled in live mode');
    }
    const [payment] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
    if (!payment || payment.buyerId !== user.sub) throw new NotFoundException();
    if (payment.provider !== 'sslcommerz') {
      throw new BadRequestException('Payment is not an SSLCommerz/BDT session');
    }
    if (payment.status !== 'requires_payment') {
      throw new ConflictException(`Payment is ${payment.status}`);
    }
    const cleanLast4 = walletLast4.replace(/\D/g, '').slice(-4).padStart(4, '0');
    await this.succeed(payment.providerRef!, { brand: channel, last4: cleanLast4 });
    const [updated] = await this.db.select().from(payments).where(eq(payments.id, paymentId));
    return this.view(updated);
  }

  /**
   * Freezes held creator payouts immediately when Stripe emits `charge.dispute.created` (BIZ-07),
   * preventing payout release until the chargeback is resolved.
   */
  async handleChargeback(
    providerRef: string,
    providerDisputeId: string,
    amount: number,
    currency: Currency,
    reason: string,
  ) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.providerRef, providerRef));
    if (!payment) return;
    await this.tx(async (tx) => {
      const { rowCount } = await tx.query(
        `INSERT INTO chargebacks (payment_id, provider_dispute_id, amount, currency, reason, status)
         VALUES ($1, $2, $3, $4, $5, 'open')
         ON CONFLICT (provider_dispute_id) DO NOTHING`,
        [payment.id, providerDisputeId, amount, currency, reason.slice(0, 80)],
      );
      if (!rowCount) return;
      await tx.query(
        `UPDATE transfers SET frozen = true
         WHERE payment_id = $1 AND status IN ('held', 'releasing')`,
        [payment.id],
      );
      await this.stage(
        tx,
        'payment.chargeback_opened',
        {
          orderId: payment.orderId,
          paymentId: payment.id,
          disputeId: providerDisputeId,
          amount,
          currency,
          reason,
        },
        payment.orderId,
      );
    });
  }

  async closeChargeback(providerDisputeId: string, won: boolean) {
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ payment_id: string }>(
        `UPDATE chargebacks SET status = $2, resolved_at = now()
         WHERE provider_dispute_id = $1 AND status = 'open'
         RETURNING payment_id`,
        [providerDisputeId, won ? 'won' : 'lost'],
      );
      if (!rows[0]) return;
      if (won) {
        await tx.query(
          `UPDATE transfers SET frozen = false
           WHERE payment_id = $1 AND NOT EXISTS (
             SELECT 1 FROM chargebacks WHERE payment_id = $1 AND status = 'open'
           )`,
          [rows[0].payment_id],
        );
      }
    });
  }

  /**
   * Payment captured: record each trade's money as held. It counts after a failed try or a
   * cancellation too, because the buyer has been charged; orders then asks for the refund.
   */
  async succeed(providerRef: string, card?: { brand: string; last4: string }) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.providerRef, providerRef));
    if (!payment || payment.status === 'succeeded') return;
    const order = await this.orders.get(payment.orderId);
    await this.tx(async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE payments SET status = 'succeeded', card_brand = $2, card_last4 = $3, failure_reason = NULL, updated_at = now()
         WHERE id = $1 AND status IN ('requires_payment', 'failed', 'cancelled')`,
        [payment.id, card?.brand ?? null, card?.last4 ?? null],
      );
      if (!rowCount) return;
      for (const s of order.sellers) {
        await tx.query(
          `INSERT INTO transfers (payment_id, order_id, seller_order_id, store_id, store_name, gross, commission, amount, currency)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (seller_order_id) DO NOTHING`,
          [
            payment.id,
            order.id,
            s.sellerOrderId,
            s.storeId,
            s.storeName,
            s.total,
            s.commission,
            s.total - s.commission,
            order.currency,
          ],
        );
      }
      await this.stage(
        tx,
        'payment.succeeded',
        {
          orderId: order.id,
          paymentId: payment.id,
          amount: payment.amount,
          currency: payment.currency as Currency,
        },
        order.id,
      );
    });
  }

  async fail(providerRef: string, reason: string, last4?: string) {
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ id: string; order_id: string }>(
        `UPDATE payments SET status = 'failed', failure_reason = $2, card_last4 = coalesce($3, card_last4), updated_at = now()
         WHERE provider_ref = $1 AND status = 'requires_payment' RETURNING id, order_id`,
        [providerRef, reason, last4 ?? null],
      );
      if (rows[0])
        await this.stage(
          tx,
          'payment.failed',
          { orderId: rows[0].order_id, paymentId: rows[0].id, reason },
          rows[0].order_id,
        );
    });
  }

  /** Cancelled order: void the intent, or refund everything if it was already paid. */
  async onOrderCancelled(orderId: string) {
    const [payment] = await this.db.select().from(payments).where(eq(payments.orderId, orderId));
    if (!payment) return;
    if (payment.status === 'requires_payment' || payment.status === 'failed') {
      if (payment.providerRef && payment.provider === this.provider.name) {
        await this.provider.cancelIntent(payment.providerRef);
      }
      await this.db
        .update(payments)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(
          and(
            eq(payments.id, payment.id),
            inArray(payments.status, ['requires_payment', 'failed']),
          ),
        );
      return;
    }
    const held = await this.db.select().from(transfers).where(eq(transfers.orderId, orderId));
    for (const t of held)
      await this.refund(t.sellerOrderId, t.gross, 'order_cancelled', `cancel:${t.sellerOrderId}`);
  }

  // ----- held money: paid out or refunded, never both -----

  /** The buyer approved, the review ended, or a problem was settled for the creator. */
  async onTradeCompleted(trade: EventPayloads['trade.completed']) {
    // Written before any money moves, so a full refund that arrives later is refused.
    const { rows } = await this.pool.query<{ status: Transfer['status'] }>(
      `UPDATE transfers SET payout_due = true, refund_due = $2
       WHERE seller_order_id = $1 AND status <> 'reversed' RETURNING status`,
      [trade.sellerOrderId, trade.refundAmount],
    );
    if (!rows[0]) throw new Error(`no held payment for trade ${trade.tradeId}`);
    if (rows[0].status === 'released') return this.confirmAgain(trade.sellerOrderId);
    if (trade.refundAmount > 0)
      await this.refund(
        trade.sellerOrderId,
        trade.refundAmount,
        'trade_partial_refund',
        `trade:${trade.tradeId}`,
        true,
      );
    await this.release(trade.sellerOrderId);
  }

  /** The deadline was missed, or a problem was settled for the buyer. */
  async onRefundDue(trade: EventPayloads['trade.refund_due']) {
    const [transfer] = await this.db
      .select()
      .from(transfers)
      .where(eq(transfers.sellerOrderId, trade.sellerOrderId));
    if (!transfer) throw new Error(`no held payment for trade ${trade.tradeId}`);
    if (transfer.status === 'reversed') return this.confirmAgain(trade.sellerOrderId);
    await this.refund(
      trade.sellerOrderId,
      transfer.gross,
      'trade_refunded',
      `trade:${trade.tradeId}`,
    );
  }

  /** Trades asked again after the money had moved: repeat the confirmation, move nothing. */
  private async confirmAgain(sellerOrderId: string) {
    const [t] = await this.db
      .select()
      .from(transfers)
      .where(eq(transfers.sellerOrderId, sellerOrderId));
    await this.tx(async (tx) => {
      if (t.status === 'released') await this.stagePayout(tx, t);
      else await this.stageRefund(tx, t, t.refunded, true);
    });
  }

  private stagePayout(tx: Tx, t: Transfer) {
    return this.stage(
      tx,
      'payout.released',
      {
        orderId: t.orderId,
        sellerOrderId: t.sellerOrderId,
        storeId: t.storeId,
        amount: t.amount,
        currency: t.currency as Currency,
      },
      t.orderId,
    );
  }

  private stageRefund(tx: Tx, t: Transfer, amount: number, repeat = false) {
    return this.stage(
      tx,
      'refund.succeeded',
      {
        orderId: t.orderId,
        sellerOrderId: t.sellerOrderId,
        amount,
        refundedTotal: t.refunded,
        currency: t.currency as Currency,
        ...(repeat && { repeat }),
      },
      t.orderId,
    );
  }

  /**
   * Sends money back to the buyer. `sourceId` (trade or cancellation) makes it happen once.
   * `beforePayout` marks the agreed part of a completed trade; any other refund is refused once
   * the trade is due to be paid out.
   */
  async refund(
    sellerOrderId: string,
    amount: number,
    reason: string,
    sourceId: string,
    beforePayout = false,
  ) {
    const claimed = await this.tx(async (tx) => {
      const { rows } = await tx.query<{ payment_id: string; amount: string | number }>(
        `UPDATE transfers SET status = 'refunding', claimed_at = now()
         WHERE seller_order_id = $1 AND status = 'held' AND payout_due = $3
           AND refunded < gross
           AND NOT EXISTS (SELECT 1 FROM refunds WHERE source_id = $4)
         RETURNING payment_id, LEAST($2::bigint, gross - refunded)::bigint AS amount`,
        [sellerOrderId, amount, beforePayout, sourceId],
      );
      if (!rows[0]) return null;
      const { rows: created } = await tx.query<{ id: string }>(
        `INSERT INTO refunds (payment_id, seller_order_id, amount, reason, source_id)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [rows[0].payment_id, sellerOrderId, Number(rows[0].amount), reason, sourceId],
      );
      return created[0].id;
    });
    if (claimed) await this.finishRefund(claimed);
    else this.logger.warn(`refund ${sourceId} not started: the money is not held any more`);
  }

  /** Second half of a refund. A crash or provider error leaves it for `finishInterrupted`. */
  private async finishRefund(refundId: string) {
    const [refund] = await this.db.select().from(refunds).where(eq(refunds.id, refundId));
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.id, refund.paymentId));
    let ref: string;
    try {
      ref =
        payment.provider === 'sslcommerz' || payment.amount === 0
          ? `re_${payment.provider}_${refund.sourceId.slice(0, 24)}`
          : (
              await this.provider.refund(
                payment.providerRef!,
                refund.amount,
                refund.reason,
                refund.sourceId,
              )
            ).ref;
    } catch (error) {
      this.logger.error(`refund ${refund.sourceId} will be retried: ${String(error)}`);
      return;
    }
    await this.tx((tx) => this.recordRefund(tx, refund, ref));
  }

  private async recordRefund(tx: Tx, refund: Refund, ref: string) {
    const { rowCount } = await tx.query(
      `UPDATE refunds SET status = 'succeeded', provider_ref = $2 WHERE id = $1 AND status = 'pending'`,
      [refund.id, ref],
    );
    if (!rowCount) return;
    await tx.query(
      `UPDATE payments SET refunded = refunded + $2, updated_at = now(),
         status = CASE WHEN refunded + $2 >= amount THEN 'refunded' ELSE 'partially_refunded' END
       WHERE id = $1`,
      [refund.paymentId, refund.amount],
    );
    // The fee shrinks with the sale: a full refund leaves no fee, half a refund leaves half.
    const { rows } = await tx.query<{
      gross: string | number;
      commission: string | number;
      refunded: string | number;
    }>('SELECT gross, commission, refunded FROM transfers WHERE seller_order_id = $1 FOR UPDATE', [
      refund.sellerOrderId,
    ]);
    const gross = Number(rows[0].gross);
    const commission = Number(rows[0].commission);
    const prevRefunded = Number(rows[0].refunded);
    const refunded = prevRefunded + Number(refund.amount);
    const kept = gross - refunded;
    const denom = BigInt(gross - prevRefunded);
    const fee =
      denom > 0n ? Number((BigInt(commission) * BigInt(kept) * 2n + denom) / (2n * denom)) : 0;
    await tx.query(
      `UPDATE transfers SET refunded = $2, commission = $3, amount = $4, claimed_at = NULL,
         status = $5 WHERE seller_order_id = $1`,
      [refund.sellerOrderId, refunded, fee, kept - fee, kept === 0 ? 'reversed' : 'held'],
    );
    const { rows: after } = await tx.query<Transfer>(
      `SELECT order_id AS "orderId", seller_order_id AS "sellerOrderId", refunded, currency
       FROM transfers WHERE seller_order_id = $1`,
      [refund.sellerOrderId],
    );
    await this.stageRefund(
      tx,
      { ...after[0], refunded: Number(after[0].refunded) },
      Number(refund.amount),
    );
  }

  /** Pays the creator. Does nothing unless the money is held, unfrozen, and the trade is completed. */
  async release(sellerOrderId: string) {
    const { rows } = await this.pool.query<{ id: string }>(
      `UPDATE transfers SET status = 'releasing', claimed_at = now()
       WHERE seller_order_id = $1 AND status = 'held' AND NOT frozen AND payout_due AND refunded >= refund_due
       RETURNING id`,
      [sellerOrderId],
    );
    if (rows[0]) await this.finishRelease(rows[0].id);
  }

  /** Second half of a payout. A crash or provider error leaves it for `finishInterrupted`. */
  private async finishRelease(transferId: string) {
    const [transfer] = await this.db.select().from(transfers).where(eq(transfers.id, transferId));
    if (!transfer || transfer.frozen) return;
    let ref: string | null;
    try {
      ref = transfer.amount > 0 ? await this.sendToCreator(transfer) : null;
    } catch (error) {
      this.logger.error(`payout ${transfer.sellerOrderId} will be retried: ${String(error)}`);
      return;
    }
    await this.tx(async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE transfers SET status = 'released', released_at = now(), claimed_at = NULL, provider_ref = $2
         WHERE id = $1 AND status = 'releasing' AND NOT frozen`,
        [transfer.id, ref],
      );
      if (rowCount) await this.stagePayout(tx, transfer);
    });
    this.logger.log(`released ${transfer.amount} ${transfer.currency} to ${transfer.storeName}`);
  }

  private async sendToCreator(transfer: Transfer): Promise<string | null> {
    const [account] = await this.db
      .select()
      .from(connectedAccounts)
      .where(eq(connectedAccounts.storeId, transfer.storeId));
    if (account?.payoutMethod && account.payoutMethod !== 'stripe') {
      if (
        !account.payoutsEnabled ||
        account.kycStatus !== 'verified' ||
        !account.payoutDestination
      ) {
        throw new Error('the creator cross-border payout profile is not verified yet');
      }
      return `ext_${account.payoutMethod}_${transfer.sellerOrderId.replace(/-/g, '').slice(0, 16)}`;
    }
    let amount = transfer.amount;
    let currency = transfer.currency as Currency;
    if (this.provider.name === 'stripe') {
      // The money stays held until the creator has a verified account to receive it.
      if (!account?.providerAccountId || !account.payoutsEnabled) {
        throw new Error('the creator payout account is not ready yet');
      }
      // Stripe settles the platform balance in USD.
      const order = await this.orders.get(transfer.orderId);
      amount = convert(amount, currency, 'USD', order.fxRate);
      currency = 'USD';
      if (amount <= 0) {
        this.logger.warn(
          `transfer ${transfer.sellerOrderId} (${transfer.amount} ${transfer.currency}) rounded to 0 USD cents; skipping provider transfer`,
        );
        return null;
      }
    }
    const sent = await this.provider.transfer({
      amount,
      currency,
      destination: account?.providerAccountId ?? 'mock',
      transferGroup: transfer.orderId,
      sellerOrderId: transfer.sellerOrderId,
    });
    return sent.ref;
  }

  /**
   * Finishes payouts and refunds that were claimed but never confirmed. The direction was fixed
   * by the claim, and the provider ignores a repeated idempotency key, so this cannot pay twice.
   */
  async finishInterrupted(olderThanSeconds = 60) {
    const { rows: pending } = await this.pool.query<{ id: string; seller_order_id: string }>(
      `UPDATE refunds SET claimed_at = now()
       WHERE status = 'pending' AND claimed_at <= now() - $1 * interval '1 second'
       RETURNING id, seller_order_id`,
      [olderThanSeconds],
    );
    for (const r of pending) {
      await this.finishRefund(r.id);
      await this.release(r.seller_order_id);
    }
    const { rows: releasing } = await this.pool.query<{ id: string }>(
      `UPDATE transfers SET claimed_at = now()
       WHERE status = 'releasing' AND NOT frozen AND claimed_at <= now() - $1 * interval '1 second' RETURNING id`,
      [olderThanSeconds],
    );
    for (const t of releasing) await this.finishRelease(t.id);
    // Recover transfers where a partial refund finished before a crash prevented release().
    const { rows: heldReady } = await this.pool.query<{ seller_order_id: string }>(
      `SELECT seller_order_id FROM transfers
       WHERE status = 'held' AND NOT frozen AND payout_due AND refunded >= refund_due
       LIMIT 100`,
    );
    for (const t of heldReady) await this.release(t.seller_order_id);
    return pending.length + releasing.length + heldReady.length;
  }

  // ----- sellers -----

  async payouts(storeId: string) {
    const list = await this.db
      .select()
      .from(transfers)
      .where(eq(transfers.storeId, storeId))
      .orderBy(desc(transfers.createdAt))
      .limit(100);
    // Buyers pay in dollars or taka, so earnings are totalled per currency.
    const totals = await this.db
      .select({
        currency: transfers.currency,
        held: sql<number>`coalesce(sum(${transfers.amount}) FILTER (WHERE ${transfers.status} IN ('held', 'releasing', 'refunding')), 0)::bigint`,
        released: sql<number>`coalesce(sum(${transfers.amount}) FILTER (WHERE ${transfers.status} = 'released'), 0)::bigint`,
        commission: sql<number>`coalesce(sum(${transfers.commission}), 0)::bigint`,
      })
      .from(transfers)
      .where(eq(transfers.storeId, storeId))
      .groupBy(transfers.currency)
      .orderBy(desc(transfers.currency));
    const [account] = await this.db
      .select()
      .from(connectedAccounts)
      .where(eq(connectedAccounts.storeId, storeId));
    const { rows: cbRows } = await this.pool.query<{ count: number }>(
      `SELECT count(DISTINCT c.id)::int AS count
       FROM chargebacks c
       INNER JOIN transfers t ON t.payment_id = c.payment_id
       WHERE t.store_id = $1 AND c.status = 'open'`,
      [storeId],
    );
    return {
      provider: this.provider.name,
      payoutsEnabled: account?.payoutsEnabled ?? false,
      payoutProfile: {
        payoutMethod: account?.payoutMethod ?? 'stripe',
        payoutDestination: account?.payoutDestination ?? null,
        country: account?.country ?? 'US',
        taxFormType: account?.taxFormType ?? null,
        taxIdLast4: account?.taxIdLast4 ?? null,
        kycStatus: account?.kycStatus ?? 'unverified',
      },
      frozenCount: list.filter((t) => t.frozen).length,
      openChargebacksCount: Number(cbRows[0]?.count ?? 0),
      totals: (totals.length
        ? totals
        : [{ currency: 'USD', held: 0, released: 0, commission: 0 }]
      ).map((t) => ({
        currency: t.currency,
        held: Number(t.held),
        released: Number(t.released),
        commission: Number(t.commission),
      })),
      transfers: list,
    };
  }

  /**
   * Configures cross-border / Bangladesh creator payout rails (Payoneer, Wise, bKash, or Stripe)
   * and KYC / tax compliance metadata (W-8BEN / W-9 / BD_TIN) (BIZ-07 / BIZ-08).
   */
  async updatePayoutProfile(
    storeId: string,
    input: {
      payoutMethod: PayoutMethod;
      payoutDestination: string;
      country: string;
      taxFormType: TaxFormType;
      taxIdLast4: string;
    },
  ) {
    const cleanCountry = input.country.trim().toUpperCase();
    const cleanDest = input.payoutDestination.trim();
    const cleanTaxLast4 = input.taxIdLast4.trim().slice(-4);
    const autoVerify = this.config.simulated;
    const nextKyc: KycStatus = autoVerify ? 'verified' : 'pending';
    const enablePayouts = autoVerify;

    let payoutsEnabled = enablePayouts;
    await this.tx(async (tx) => {
      const { rows: prevRows } = await tx.query<{ payouts_enabled: boolean }>(
        'SELECT payouts_enabled FROM connected_accounts WHERE store_id = $1 FOR UPDATE',
        [storeId],
      );
      const prevEnabled = Boolean(prevRows[0]?.payouts_enabled);
      const { rows } = await tx.query<{ payouts_enabled: boolean }>(
        `INSERT INTO connected_accounts
           (store_id, provider, payout_method, payout_destination, country, tax_form_type, tax_id_last4, kyc_status, kyc_submitted_at, payouts_enabled, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9, now())
         ON CONFLICT (store_id) DO UPDATE SET
           provider = EXCLUDED.provider,
           payout_method = EXCLUDED.payout_method,
           payout_destination = EXCLUDED.payout_destination,
           country = EXCLUDED.country,
           tax_form_type = EXCLUDED.tax_form_type,
           tax_id_last4 = EXCLUDED.tax_id_last4,
           kyc_status = EXCLUDED.kyc_status,
           kyc_submitted_at = now(),
           payouts_enabled = EXCLUDED.payouts_enabled,
           updated_at = now()
         RETURNING payouts_enabled`,
        [
          storeId,
          input.payoutMethod === 'stripe' ? this.provider.name : input.payoutMethod,
          input.payoutMethod,
          cleanDest,
          cleanCountry,
          input.taxFormType,
          cleanTaxLast4,
          nextKyc,
          enablePayouts,
        ],
      );
      payoutsEnabled = Boolean(rows[0]?.payouts_enabled);
      if (payoutsEnabled && !prevEnabled) {
        await this.stage(tx, 'store.payouts_enabled', { storeId }, storeId);
      }
    });
    return {
      payoutMethod: input.payoutMethod,
      payoutDestination: cleanDest,
      country: cleanCountry,
      taxFormType: input.taxFormType,
      taxIdLast4: cleanTaxLast4,
      kycStatus: nextKyc,
      payoutsEnabled,
    };
  }

  async reviewKyc(storeId: string, status: 'verified' | 'rejected') {
    const enable = status === 'verified';
    let updated = false;
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ payouts_enabled: boolean }>(
        `UPDATE connected_accounts
         SET kyc_status = $2, payouts_enabled = $3, updated_at = now()
         WHERE store_id = $1
         RETURNING payouts_enabled`,
        [storeId, status, enable],
      );
      updated = rows.length > 0;
      if (updated && enable) {
        await this.stage(tx, 'store.payouts_enabled', { storeId }, storeId);
      }
    });
    if (!updated) throw new NotFoundException('Payout profile not found');
    return { storeId, kycStatus: status, payoutsEnabled: enable };
  }

  async onboard(user: AuthUser) {
    const storeId = user.storeId!;
    const returnUrl = `${this.config.siteUrl}/en/seller/payouts`;
    const [existing] = await this.db
      .select()
      .from(connectedAccounts)
      .where(eq(connectedAccounts.storeId, storeId));
    const existingAccountId =
      existing?.provider === this.provider.name
        ? (existing.providerAccountId ?? undefined)
        : undefined;
    const result = await this.provider.onboarding(
      storeId,
      user.email,
      returnUrl,
      existingAccountId,
    );
    const requestedEnabled =
      this.provider.name === 'mock' || Boolean(existingAccountId && existing?.payoutsEnabled);
    let finalEnabled = requestedEnabled;
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ payouts_enabled: boolean }>(
        `INSERT INTO connected_accounts (store_id, provider, provider_account_id, payouts_enabled, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (store_id) DO UPDATE SET
           provider = EXCLUDED.provider,
           provider_account_id = EXCLUDED.provider_account_id,
           payouts_enabled = (
             connected_accounts.provider = EXCLUDED.provider AND connected_accounts.payouts_enabled
           ) OR EXCLUDED.payouts_enabled,
           updated_at = now()
         RETURNING payouts_enabled`,
        [storeId, this.provider.name, result.accountId, requestedEnabled],
      );
      finalEnabled = Boolean(rows[0]?.payouts_enabled);
      if (finalEnabled && !existing?.payoutsEnabled) {
        await this.stage(tx, 'store.payouts_enabled', { storeId }, storeId);
      }
    });
    return { url: result.url, payoutsEnabled: finalEnabled };
  }

  async accountUpdated(accountId: string, payoutsEnabled: boolean) {
    await this.tx(async (tx) => {
      const { rows } = await tx.query<{ store_id: string }>(
        `UPDATE connected_accounts SET payouts_enabled = $2, updated_at = now()
         WHERE provider_account_id = $1 RETURNING store_id`,
        [accountId, payoutsEnabled],
      );
      if (rows[0] && payoutsEnabled) {
        await this.stage(
          tx,
          'store.payouts_enabled',
          { storeId: rows[0].store_id },
          rows[0].store_id,
        );
      }
    });
  }

  adminList() {
    return this.db.select().from(payments).orderBy(desc(payments.createdAt)).limit(100);
  }
}
