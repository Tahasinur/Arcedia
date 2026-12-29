import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type pg from 'pg';
import {
  buildPdf,
  formatMoney,
  signCertificate,
  type Currency,
  type TradeEvent,
} from '@arcedia/contracts';
import { EventBus, type AuthUser } from '@arcedia/service-kit';
import { CONFIG, type OrdersConfig } from '../config.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import {
  orderLines,
  orders,
  sellerOrders,
  statusHistory,
  type OrderStatus,
  type SellerOrderStatus,
} from '../db/schema.js';
import { stage } from './order-events.js';

type Tx = pg.PoolClient;

/** Paid and not refunded: what counts as a sale. */
const SOLD: SellerOrderStatus[] = [
  'paid',
  'pending_acceptance',
  'in_progress',
  'reviewing',
  'disputed',
  'completed',
];

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: OrdersConfig,
    private readonly bus: EventBus,
  ) {}

  // ---------------- reads ----------------

  private async load(orderId: string) {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, orderId));
    if (!order) throw new NotFoundException('Order not found');
    const [sellers, lines, history] = await Promise.all([
      this.db
        .select()
        .from(sellerOrders)
        .where(eq(sellerOrders.orderId, orderId))
        .orderBy(asc(sellerOrders.storeName)),
      this.db
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, orderId))
        .orderBy(asc(orderLines.id)),
      this.db
        .select()
        .from(statusHistory)
        .where(eq(statusHistory.orderId, orderId))
        .orderBy(asc(statusHistory.id)),
    ]);
    return {
      ...order,
      fxRate: Number(order.fxRate),
      sellerOrders: sellers.map((s) => ({
        ...s,
        lines: lines
          .filter((l) => l.sellerOrderId === s.id)
          .map((l) => ({ ...l, taxRate: Number(l.taxRate) })),
      })),
      history,
    };
  }

  /** Buyers see their orders, sellers the orders containing their store, admins everything. */
  async detail(orderId: string, user: AuthUser) {
    const order = await this.load(orderId);
    const isBuyer = order.buyerId === user.sub;
    const isAdmin = user.roles.includes('admin');
    const isSeller = !!user.storeId && order.sellerOrders.some((s) => s.storeId === user.storeId);
    if (!isBuyer && !isAdmin && !isSeller) throw new ForbiddenException();
    return isBuyer || isAdmin ? order : this.sellerView(order, user.storeId!);
  }

  /**
   * One order can hold work from several creators. Each sees their own part only: no contact
   * details, no other creators' work or prices, and the brief only if they were commissioned.
   */
  private sellerView(order: Awaited<ReturnType<OrdersService['load']>>, storeId: string) {
    const { buyerEmail: _, delivery, history, ...rest } = order;
    const mine = order.sellerOrders.filter((s) => s.storeId === storeId);
    const sum = (key: 'subtotal' | 'tax' | 'total') => mine.reduce((n, s) => n + s[key], 0);
    const commissioned = mine.some((s) => s.lines.some((l) => l.listingType === 'commission'));
    return {
      ...rest,
      subtotal: sum('subtotal'),
      taxTotal: sum('tax'),
      total: sum('total'),
      delivery: commissioned && delivery.brief ? { brief: delivery.brief } : {},
      sellerOrders: mine,
      history: history.filter(
        (h) => !h.sellerOrderId || mine.some((s) => s.id === h.sellerOrderId),
      ),
    };
  }

  async mine(buyerId: string) {
    const list = await this.db
      .select()
      .from(orders)
      .where(eq(orders.buyerId, buyerId))
      .orderBy(desc(orders.createdAt))
      .limit(50);
    if (list.length === 0) return [];
    const lines = await this.db
      .select({
        orderId: orderLines.orderId,
        productId: orderLines.productId,
        title: orderLines.title,
        image: orderLines.image,
        quantity: orderLines.quantity,
      })
      .from(orderLines)
      .where(
        inArray(
          orderLines.orderId,
          list.map((o) => o.id),
        ),
      );
    return list.map((o) => ({
      ...o,
      fxRate: Number(o.fxRate),
      items: lines.filter((l) => l.orderId === o.id),
    }));
  }

  async sellerList(storeId: string, status?: SellerOrderStatus) {
    const rows = await this.db
      .select({
        seller: sellerOrders,
        order: {
          id: orders.id,
          number: orders.number,
          buyerName: orders.buyerName,
          currency: orders.currency,
          createdAt: orders.createdAt,
        },
      })
      .from(sellerOrders)
      .innerJoin(orders, eq(orders.id, sellerOrders.orderId))
      .where(
        and(
          eq(sellerOrders.storeId, storeId),
          status ? eq(sellerOrders.status, status) : undefined,
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(100);
    const lines = rows.length
      ? await this.db
          .select()
          .from(orderLines)
          .where(
            inArray(
              orderLines.sellerOrderId,
              rows.map((r) => r.seller.id),
            ),
          )
      : [];
    return rows.map((r) => ({
      ...r.seller,
      order: r.order,
      lines: lines.filter((l) => l.sellerOrderId === r.seller.id),
    }));
  }

  /** Revenue per day and totals for the seller dashboard (last 30 days, net of refunds). */
  async sellerSales(storeId: string) {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const netSub = sql`CASE WHEN ${sellerOrders.total} > 0 THEN GREATEST(0, ${sellerOrders.subtotal} - round(${sellerOrders.subtotal}::numeric * ${sellerOrders.refunded} / ${sellerOrders.total})) ELSE 0 END`;
    const byDay = await this.db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${orders.createdAt}), 'YYYY-MM-DD')`,
        revenue: sql<number>`sum(CASE WHEN ${orders.currency} = 'USD' THEN (${netSub}) ELSE round((${netSub}) / ${orders.fxRate}) END)::bigint`,
        orders: sql<number>`count(*)::int`,
      })
      .from(sellerOrders)
      .innerJoin(orders, eq(orders.id, sellerOrders.orderId))
      .where(
        and(
          eq(sellerOrders.storeId, storeId),
          gte(orders.createdAt, since),
          inArray(sellerOrders.status, SOLD),
        ),
      )
      .groupBy(sql`1`)
      .orderBy(sql`1`);
    const [pending] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(sellerOrders)
      .where(
        and(
          eq(sellerOrders.storeId, storeId),
          inArray(sellerOrders.status, ['pending_acceptance', 'in_progress']),
        ),
      );
    return {
      currency: 'USD',
      days: byDay.map((d) => ({ ...d, revenue: Number(d.revenue) })),
      revenue30d: byDay.reduce((n, d) => n + Number(d.revenue), 0),
      orders30d: byDay.reduce((n, d) => n + d.orders, 0),
      toDeliver: pending.n,
    };
  }

  async adminList(status?: OrderStatus) {
    return this.db
      .select()
      .from(orders)
      .where(status ? eq(orders.status, status) : undefined)
      .orderBy(desc(orders.createdAt))
      .limit(100);
  }

  async adminStats() {
    const [row] = await this.db
      .select({
        orders: sql<number>`count(*)::int`,
        paid: sql<number>`count(*) FILTER (WHERE ${orders.status} IN ('paid','completed','partially_refunded'))::int`,
        cancelled: sql<number>`count(*) FILTER (WHERE ${orders.status} = 'cancelled')::int`,
      })
      .from(orders);
    const netTotal = sql`GREATEST(0, ${sellerOrders.total} - ${sellerOrders.refunded})`;
    const [gmvRow] = await this.db
      .select({
        gmv: sql<number>`coalesce(sum(CASE WHEN ${orders.currency} = 'USD' THEN (${netTotal}) ELSE round((${netTotal}) / ${orders.fxRate}) END), 0)::bigint`,
      })
      .from(sellerOrders)
      .innerJoin(orders, eq(orders.id, sellerOrders.orderId))
      .where(
        and(
          inArray(orders.status, ['paid', 'completed', 'partially_refunded']),
          inArray(sellerOrders.status, SOLD),
        ),
      );
    const [fees] = await this.db
      .select({
        commission: sql<number>`coalesce(sum(CASE WHEN ${orders.currency} = 'USD' THEN ${sellerOrders.commission} ELSE round(${sellerOrders.commission} / ${orders.fxRate}) END), 0)::bigint`,
      })
      .from(sellerOrders)
      .innerJoin(orders, eq(orders.id, sellerOrders.orderId))
      .where(inArray(sellerOrders.status, SOLD));
    return {
      ...row,
      currency: 'USD',
      gmv: Number(gmvRow.gmv),
      commission: Number(fees.commission),
    };
  }

  /** What payments and trades need to know about an order. */
  async internal(orderId: string) {
    const order = await this.load(orderId);
    return {
      id: order.id,
      number: order.number,
      buyerId: order.buyerId,
      buyerEmail: order.buyerEmail,
      buyerName: order.buyerName,
      brief: order.delivery.brief ?? null,
      status: order.status,
      currency: order.currency,
      fxRate: order.fxRate,
      total: order.total,
      paymentDeadline: order.paymentDeadline,
      sellers: order.sellerOrders.map((s) => ({
        sellerOrderId: s.id,
        storeId: s.storeId,
        storeName: s.storeName,
        total: s.total,
        commission: s.commission,
        refunded: s.refunded,
        status: s.status,
        line: {
          productId: s.lines[0].productId,
          title: s.lines[0].title,
          image: s.lines[0].image,
          quantity: s.lines[0].quantity,
          listingType: s.lines[0].listingType,
          deliveryDays: s.lines[0].deliveryDays,
          revisions: s.lines[0].revisions,
          brief: s.lines[0].brief ?? null,
          referenceUrls: s.lines[0].referenceUrls ?? [],
          license: s.lines[0].license ?? 'personal',
          assetVersion: s.lines[0].assetVersion ?? '1.0.0',
          requireAcceptance: Boolean(s.lines[0].requireAcceptance),
        },
      })),
    };
  }

  /** BIZ-11: Generates a downloadable PDF Tax Invoice for buyer, seller, or admin. */
  async invoicePdf(orderId: string, user: AuthUser) {
    const order = await this.detail(orderId, user);
    const currency = order.currency as Currency;
    const fmt = (minor: number) => formatMoney({ amount: minor, currency });
    const invoiceNumber = `INV-${order.number}`;
    const seal = signCertificate(
      `${invoiceNumber}|${order.id}|${order.total}|${order.currency}`,
      this.config.internalKey,
    );
    const lines = order.sellerOrders.flatMap((so) =>
      so.lines.map(
        (l) =>
          `${l.quantity}x ${l.title} (${so.storeName}) - ${fmt(l.total)} [incl. tax ${fmt(so.tax)}]`,
      ),
    );
    const pdf = buildPdf({
      title: `Tax Invoice #${order.number}`,
      subtitle: `Invoice ${invoiceNumber} | Status: ${order.status.toUpperCase()}`,
      metadata: {
        'Invoice Number': invoiceNumber,
        'Order ID': order.id,
        'Issued Date': new Date(order.createdAt).toISOString().slice(0, 10),
        'Bill To': `${order.buyerName} (${'email' in order.delivery && order.delivery.email ? order.delivery.email : 'on file'})`,
        Currency: `${order.currency} (FX ${order.fxRate} BDT/USD)`,
        'Tax Included': fmt(order.taxTotal),
        'Total Paid': fmt(order.total),
        'Verification Seal': seal,
      },
      sections: [
        { heading: 'Line Items', lines },
        {
          heading: 'Tax & Escrow Summary',
          lines: [
            `Subtotal (tax inclusive): ${fmt(order.subtotal)}`,
            `VAT / Digital Goods Tax Included: ${fmt(order.taxTotal)}`,
            'Funds are held in Arcedia SafeTrade escrow until delivery review completes.',
          ],
        },
      ],
      footer: `Arcedia Marketplace Tax Invoice | ${invoiceNumber} | Seal ${seal}`,
    });
    return { filename: `arcedia-invoice-${order.number}.pdf`, pdf };
  }

  /** Verified-purchase check used by reviews: the buyer has received the work. */
  async hasPurchased(buyerId: string, productId: string) {
    const [row] = await this.db
      .select({ id: orderLines.id })
      .from(orderLines)
      .innerJoin(sellerOrders, eq(sellerOrders.id, orderLines.sellerOrderId))
      .innerJoin(orders, eq(orders.id, orderLines.orderId))
      .where(
        and(
          eq(orders.buyerId, buyerId),
          eq(orderLines.productId, productId),
          inArray(sellerOrders.status, ['reviewing', 'completed']),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  // ---------------- transitions ----------------

  private async inTx<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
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

  private history(
    tx: Tx,
    orderId: string,
    status: string,
    note: string | null,
    sellerOrderId: string | null = null,
  ) {
    return tx.query(
      'INSERT INTO status_history (order_id, seller_order_id, status, note) VALUES ($1, $2, $3, $4)',
      [orderId, sellerOrderId, status, note],
    );
  }

  async markPaid(orderId: string) {
    await this.inTx(async (tx) => {
      const { rows } = await tx.query<{ status: OrderStatus; buyer_id: string }>(
        'SELECT status, buyer_id FROM orders WHERE id = $1 FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order) return;
      if (order.status === 'cancelled') {
        // Paid after the window closed: announce the cancellation again so payments refunds it.
        await stage(
          this.bus,
          tx,
          'order.cancelled',
          { orderId, buyerId: order.buyer_id, reason: 'paid_after_cancellation' },
          orderId,
        );
        return;
      }
      if (order.status !== 'pending_payment') return;
      await tx.query(
        `UPDATE orders SET status = 'paid', paid_at = now(), updated_at = now() WHERE id = $1`,
        [orderId],
      );
      const { rows: sellers } = await tx.query<{ id: string; store_id: string }>(
        `UPDATE seller_orders SET status = 'paid', updated_at = now() WHERE order_id = $1 RETURNING id, store_id`,
        [orderId],
      );
      await this.history(tx, orderId, 'paid', 'Payment captured');
      await stage(this.bus, tx, 'order.paid', { orderId, buyerId: order.buyer_id }, orderId);
      for (const s of sellers) {
        await stage(
          this.bus,
          tx,
          'seller_order.status_changed',
          {
            orderId,
            sellerOrderId: s.id,
            storeId: s.store_id,
            buyerId: order.buyer_id,
            status: 'paid',
          },
          orderId,
        );
      }
    });
  }

  async cancel(orderId: string, reason: string) {
    return this.inTx(async (tx) => {
      const { rows } = await tx.query<{ status: OrderStatus; buyer_id: string }>(
        'SELECT status, buyer_id FROM orders WHERE id = $1 FOR UPDATE',
        [orderId],
      );
      if (rows[0]?.status !== 'pending_payment') return false;
      await tx.query(
        `UPDATE orders SET status = 'cancelled', cancel_reason = $2, updated_at = now() WHERE id = $1`,
        [orderId, reason],
      );
      await tx.query(
        `UPDATE seller_orders SET status = 'cancelled', updated_at = now() WHERE order_id = $1`,
        [orderId],
      );
      await this.history(tx, orderId, 'cancelled', reason);
      await stage(
        this.bus,
        tx,
        'order.cancelled',
        { orderId, buyerId: rows[0].buyer_id, reason },
        orderId,
      );
      return true;
    });
  }

  async cancelByBuyer(orderId: string, user: AuthUser) {
    const order = await this.load(orderId);
    if (order.buyerId !== user.sub) throw new ForbiddenException();
    if (!(await this.cancel(orderId, 'cancelled_by_buyer')))
      throw new BadRequestException('Only unpaid orders can be cancelled');
    return this.detail(orderId, user);
  }

  /** Copies the state of a trade to its seller order, unless a newer one is already there. */
  async followTrade(trade: TradeEvent) {
    const status = trade.state as SellerOrderStatus;
    await this.inTx(async (tx) => {
      // Locked first, so two trades finishing together cannot both think the other is open.
      await tx.query('SELECT 1 FROM orders WHERE id = $1 FOR UPDATE', [trade.orderId]);
      const { rowCount } = await tx.query(
        `UPDATE seller_orders SET status = $2, trade_version = $3, updated_at = now()
         WHERE id = $1 AND trade_version < $3
           AND status NOT IN ('pending_payment', 'cancelled', 'refunded')`,
        [trade.sellerOrderId, status, trade.version],
      );
      if (!rowCount) return;
      await this.history(tx, trade.orderId, status, trade.title, trade.sellerOrderId);
      await stage(
        this.bus,
        tx,
        'seller_order.status_changed',
        {
          orderId: trade.orderId,
          sellerOrderId: trade.sellerOrderId,
          storeId: trade.storeId,
          buyerId: trade.buyerId,
          status,
        },
        trade.orderId,
      );
      // The order is complete once every trade in it is over.
      const { rows: open } = await tx.query(
        `SELECT 1 FROM seller_orders WHERE order_id = $1 AND status NOT IN ('completed', 'cancelled', 'refunded')`,
        [trade.orderId],
      );
      if (open.length === 0) {
        const done = await tx.query(
          `UPDATE orders SET status = 'completed', updated_at = now() WHERE id = $1 AND status = 'paid'`,
          [trade.orderId],
        );
        if (done.rowCount) await this.history(tx, trade.orderId, 'completed', null);
      }
    });
  }

  /** `refundedTotal` is everything refunded so far, so the same event twice changes nothing. */
  async applyRefund(sellerOrderId: string, refundedTotal: number) {
    await this.inTx(async (tx) => {
      const { rows: orderRows } = await tx.query<{ id: string; buyer_id: string }>(
        'SELECT id, buyer_id FROM orders WHERE id = (SELECT order_id FROM seller_orders WHERE id = $1) FOR UPDATE',
        [sellerOrderId],
      );
      if (!orderRows[0]) return;
      const { rows } = await tx.query<{
        order_id: string;
        store_id: string;
        total: string;
        refunded: string;
      }>(
        `UPDATE seller_orders
         SET refunded = LEAST(total, $2::bigint),
             commission = CASE
               WHEN total - refunded > 0
                 THEN GREATEST(0, round(commission::numeric * (total - LEAST(total, $2::bigint)) / (total - refunded))::bigint)
               ELSE 0
             END,
             updated_at = now()
         WHERE id = $1 AND refunded < LEAST(total, $2::bigint)
         RETURNING order_id, store_id, total, refunded`,
        [sellerOrderId, refundedTotal],
      );
      if (!rows[0]) return;
      const orderId = rows[0].order_id;
      const total = Number(rows[0].total);
      const refunded = Number(rows[0].refunded);
      if (refunded >= total) {
        const flipped = await tx.query(
          `UPDATE seller_orders SET status = 'refunded' WHERE id = $1 AND status <> 'refunded'`,
          [sellerOrderId],
        );
        if (flipped.rowCount) {
          await stage(
            this.bus,
            tx,
            'seller_order.status_changed',
            {
              orderId,
              sellerOrderId,
              storeId: rows[0].store_id,
              buyerId: orderRows[0].buyer_id,
              status: 'refunded',
            },
            orderId,
          );
        }
      }
      const { rows: sums } = await tx.query<{ total: string; refunded: string }>(
        'SELECT sum(total)::bigint AS total, sum(refunded)::bigint AS refunded FROM seller_orders WHERE order_id = $1',
        [orderId],
      );
      const status =
        Number(sums[0].refunded) >= Number(sums[0].total) ? 'refunded' : 'partially_refunded';
      await tx.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [
        orderId,
        status,
      ]);
      await this.history(tx, orderId, status, null, sellerOrderId);
    });
  }

  /** Unpaid orders past their payment window are cancelled; the stock goes back. */
  async cancelExpired() {
    const expired = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.status, 'pending_payment'), sql`${orders.paymentDeadline} < now()`))
      .limit(50);
    for (const o of expired) await this.cancel(o.id, 'payment_timeout');
    return expired.length;
  }
}
