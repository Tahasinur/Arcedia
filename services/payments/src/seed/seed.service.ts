import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { BUYERS, demoId, demoOrders, STORES } from '@arcedia/demo-data';
import { CONFIG, type PaymentsConfig } from '../config.js';
import { DB, POOL, type Database } from '../db/database.module.js';
import { paymentMethods, payments } from '../db/schema.js';
import { MethodsService } from '../methods/methods.service.js';
import { PaymentProvider } from '../providers/payment-provider.js';
import { StripeProvider } from '../providers/stripe.provider.js';

const COMMISSION = 0.08;

/** Payments, escrow transfers and payout accounts matching the demo order history. */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(CONFIG) private readonly config: PaymentsConfig,
    private readonly provider: PaymentProvider,
    private readonly methods: MethodsService,
  ) {}

  async onApplicationBootstrap() {
    if (!this.config.seed) return;
    await this.seed();
    // Stripe calls must not delay the boot.
    this.seedCards().catch((error) => this.logger.warn(`demo cards skipped: ${error.message}`));
  }

  /** Each demo buyer has a saved Visa, so "pay with a saved card" works out of the box. */
  async seedCards() {
    const [{ n }] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(paymentMethods)
      .where(sql`${paymentMethods.provider} = ${this.provider.name}`);
    if (n > 0) return;
    for (const buyer of BUYERS) {
      if (this.provider instanceof StripeProvider) {
        const customer = await this.methods.customerOf({ sub: buyer.id, email: buyer.email });
        await this.methods.store(buyer.id, await this.provider.attachTestCard(customer));
      } else {
        await this.methods.store(buyer.id, {
          ref: `mock_pm_${buyer.id}`,
          brand: 'visa',
          last4: '4242',
          expMonth: 12,
          expYear: 2030,
        });
      }
    }
    this.logger.log('demo saved cards loaded');
  }

  async seed() {
    const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(payments);
    if (n > 0) return;
    const names = new Map(STORES.map((s) => [s.id, s.name]));
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('seed:payments'))");
      const { rows: existing } = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM payments',
      );
      if (existing[0].n > 0) {
        await client.query('COMMIT');
        return;
      }
      for (const s of STORES) {
        await client.query(
          `INSERT INTO connected_accounts (store_id, provider, provider_account_id, payouts_enabled) VALUES ($1, 'mock', $2, true) ON CONFLICT DO NOTHING`,
          [s.id, `mock_acct_${s.slug}`],
        );
      }
      const brands = ['visa', 'mastercard', 'amex'];
      for (const [index, o] of demoOrders().entries()) {
        const total = o.lines.reduce((n, l) => n + l.unitPriceUsd * l.quantity, 0);
        const refunded = o.lines
          .filter((l) => l.state === 'refunded')
          .reduce((n, l) => n + l.unitPriceUsd * l.quantity, 0);
        const paymentId = demoId('payment', o.id);
        await client.query(
          `INSERT INTO payments (id, order_id, buyer_id, provider, provider_ref, amount, currency, status, card_brand, card_last4, created_at, updated_at, refunded)
           VALUES ($1,$2,$3,'mock',$4,$5,'USD',$9,$6,$7,$8,$8,$10)`,
          [
            paymentId,
            o.id,
            o.buyerId,
            `mock_pi_${o.number}`,
            total,
            brands[index % 3],
            ['4242', '4444', '0005'][index % 3],
            o.createdAt,
            !refunded ? 'succeeded' : refunded === total ? 'refunded' : 'partially_refunded',
            refunded,
          ],
        );
        for (const [i, l] of o.lines.entries()) {
          const gross = l.unitPriceUsd * l.quantity;
          const back = l.state === 'refunded';
          const released = l.state === 'completed';
          const commission = back ? 0 : Math.round(gross * COMMISSION);
          await client.query(
            `INSERT INTO transfers (payment_id, order_id, seller_order_id, store_id, store_name, gross, commission, amount, refunded, currency, status, payout_due, provider_ref, created_at, released_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'USD',$10,$11,$12,$13,$14)`,
            [
              paymentId,
              o.id,
              l.sellerOrderId,
              l.storeId,
              names.get(l.storeId),
              gross,
              commission,
              back ? 0 : gross - commission,
              back ? gross : 0,
              back ? 'reversed' : released ? 'released' : 'held',
              released,
              released ? `mock_tr_${o.number}_${i}` : null,
              o.createdAt,
              released ? o.createdAt : null,
            ],
          );
          if (back)
            await client.query(
              `INSERT INTO refunds (payment_id, seller_order_id, amount, reason, provider_ref, source_id, status, created_at)
               VALUES ($1,$2,$3,'trade_refunded',$4,$5,'succeeded',$6)`,
              [
                paymentId,
                l.sellerOrderId,
                gross,
                `mock_re_${o.number}_${i}`,
                `trade:${l.tradeId}`,
                o.createdAt,
              ],
            );
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    this.logger.log('demo payments loaded');
  }
}
