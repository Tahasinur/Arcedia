import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { BUYER, resetDatabase, STORE_A } from './setup-env.js';

/** The promise of SafeTrade: held money is paid out or refunded, never both. */
describe('Held money (e2e)', () => {
  let app: INestApplication;
  let db: pg.Client;
  let service: import('../src/payments/payments.service.js').PaymentsService;
  let provider: import('../src/providers/payment-provider.js').PaymentProvider;

  /** Every call that would move real money, counted once per idempotency key like Stripe does. */
  const paidOut = new Map<string, number>();
  const paidBack = new Map<string, number>();
  let failing = false;
  const pause = () => new Promise((r) => setTimeout(r, Math.random() * 8));

  const GROSS = 10_000;
  /** One paid order with a single trade: 8% goes to the marketplace. */
  const hold = async () => {
    const t = { tradeId: randomUUID(), orderId: randomUUID(), sellerOrderId: randomUUID() };
    const { rows } = await db.query(
      `INSERT INTO payments (order_id, buyer_id, provider, provider_ref, amount, currency, status)
       VALUES ($1,$2,'mock',$3,$4,'USD','succeeded') RETURNING id`,
      [t.orderId, BUYER, `mock_${t.orderId}`, GROSS],
    );
    await db.query(
      `INSERT INTO transfers (payment_id, order_id, seller_order_id, store_id, store_name, gross, commission, amount, currency)
       VALUES ($1,$2,$3,$4,'Pixel Foundry',$5,800,9200,'USD')`,
      [rows[0].id, t.orderId, t.sellerOrderId, STORE_A, GROSS],
    );
    return t;
  };
  type Held = Awaited<ReturnType<typeof hold>>;
  const event = (t: Held) => ({
    ...t,
    storeId: STORE_A,
    buyerId: BUYER,
    title: 'Custom character',
    version: 4,
  });
  const complete = (t: Held, refundAmount = 0) =>
    service.onTradeCompleted({ ...event(t), state: 'completed', reason: 'approve', refundAmount });
  const refund = (t: Held) =>
    service.onRefundDue({ ...event(t), state: 'refunded', reason: 'deadline_missed' });
  const row = async (t: Held) =>
    (await db.query('SELECT * FROM transfers WHERE seller_order_id = $1', [t.sellerOrderId]))
      .rows[0];
  const sent = async (t: Held, type: string) =>
    (
      await db.query(
        `SELECT payload->'data' AS data FROM outbox
         WHERE payload->>'type' = $1 AND payload->'data'->>'sellerOrderId' = $2 ORDER BY id`,
        [type, t.sellerOrderId],
      )
    ).rows.map((r) => r.data);
  const back = (t: Held) =>
    (paidBack.get(`trade:${t.tradeId}`) ?? 0) + (paidBack.get(`cancel:${t.sellerOrderId}`) ?? 0);
  const out = (t: Held) => paidOut.get(t.sellerOrderId) ?? 0;

  beforeAll(async () => {
    await resetDatabase();
    process.env.SEED_DEMO_DATA = 'false';
    const { AppModule } = await import('../src/app.module.js');
    const { configureService } = await import('@arcedia/service-kit');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureService(app, { name: 'payments', port: 0, title: 'Payments', description: '' });
    await app.init();
    service = app.get((await import('../src/payments/payments.service.js')).PaymentsService);
    provider = app.get((await import('../src/providers/payment-provider.js')).PaymentProvider);
    vi.spyOn(provider, 'transfer').mockImplementation(async (input) => {
      await pause();
      if (failing) throw new Error('provider is down');
      paidOut.set(input.sellerOrderId, input.amount);
      return { ref: `tr_${input.sellerOrderId}` };
    });
    vi.spyOn(provider, 'refund').mockImplementation(async (_ref, amount, _reason, key) => {
      await pause();
      if (failing) throw new Error('provider is down');
      paidBack.set(key, amount);
      return { ref: `re_${key}` };
    });
    db = new pg.Client({ connectionString: process.env.PAYMENTS_DATABASE_URL });
    await db.connect();
  });

  afterEach(() => {
    failing = false;
  });

  afterAll(async () => {
    await db?.end();
    await app?.close();
  });

  it('never pays out and refunds the same trade, even when both are tried at once', async () => {
    const results = { paid: 0, refunded: 0 };
    for (let round = 0; round < 60; round++) {
      const t = await hold();
      const tries = [
        () => complete(t),
        () => refund(t),
        () => service.onOrderCancelled(t.orderId),
        () => complete(t),
        () => refund(t),
      ];
      // Completing needs fewer steps than refunding, so random starts keep the race open.
      await Promise.allSettled(
        tries.map(async (go) => {
          await pause();
          await go();
        }),
      );

      const { status, amount, commission, refunded } = await row(t);
      if (status === 'released') {
        expect([out(t), back(t)]).toEqual([9200, 0]);
        results.paid += 1;
      } else {
        expect(status).toBe('reversed');
        expect([out(t), back(t)]).toEqual([0, GROSS]);
        results.refunded += 1;
      }
      expect(amount + commission + refunded).toBe(GROSS);
      const payouts = await sent(t, 'payout.released');
      const refunds = await sent(t, 'refund.succeeded');
      expect(payouts.length > 0).not.toBe(refunds.length > 0);
    }
    // Both endings really happened, so the race was not decided in advance.
    expect(results.paid).toBeGreaterThan(0);
    expect(results.refunded).toBeGreaterThan(0);
  });

  it('refuses the other direction afterwards, however often it is told', async () => {
    const paid = await hold();
    await complete(paid);
    await refund(paid);
    await service.onOrderCancelled(paid.orderId);
    expect(await row(paid)).toMatchObject({ status: 'released', amount: 9200, refunded: 0 });
    expect(back(paid)).toBe(0);

    const returned = await hold();
    await refund(returned);
    await expect(complete(returned)).rejects.toThrow(/no held payment/);
    await service.release(returned.sellerOrderId);
    expect(await row(returned)).toMatchObject({ status: 'reversed', amount: 0, refunded: GROSS });
    expect(out(returned)).toBe(0);
  });

  it('does not pay before the trade is completed', async () => {
    const t = await hold();
    await service.release(t.sellerOrderId);
    expect((await row(t)).status).toBe('held');
    expect(out(t)).toBe(0);
  });

  it('refunds the agreed part first, then pays the rest with a smaller fee', async () => {
    const t = await hold();
    await Promise.all([complete(t, 2500), complete(t, 2500)]);
    // One of the two calls may have found the refund still running: the reminder finishes it.
    await complete(t, 2500);
    expect(await row(t)).toMatchObject({
      status: 'released',
      refunded: 2500,
      commission: 600,
      amount: 6900,
    });
    expect([out(t), back(t)]).toEqual([6900, 2500]);
    expect((await sent(t, 'refund.succeeded'))[0]).toMatchObject({
      amount: 2500,
      refundedTotal: 2500,
    });
  });

  it('finishes a payout after the provider was down, without paying twice', async () => {
    const t = await hold();
    failing = true;
    await complete(t);
    expect((await row(t)).status).toBe('releasing');
    // The direction is fixed: a refund cannot slip in while the payout is unfinished.
    failing = false;
    await refund(t);
    expect(back(t)).toBe(0);
    await Promise.all([service.finishInterrupted(0), service.finishInterrupted(0)]);
    expect((await row(t)).status).toBe('released');
    expect(out(t)).toBe(9200);
    expect(await sent(t, 'payout.released')).toHaveLength(1);
  });

  it('finishes a refund after the provider was down, without refunding twice', async () => {
    const t = await hold();
    failing = true;
    await refund(t);
    expect((await row(t)).status).toBe('refunding');
    failing = false;
    await complete(t);
    expect(out(t)).toBe(0);
    await Promise.all([service.finishInterrupted(0), service.finishInterrupted(0)]);
    expect(await row(t)).toMatchObject({ status: 'reversed', refunded: GROSS });
    const { rows } = await db.query('SELECT status, refunded FROM payments WHERE order_id = $1', [
      t.orderId,
    ]);
    expect(rows[0]).toEqual({ status: 'refunded', refunded: GROSS });
    expect(await sent(t, 'refund.succeeded')).toHaveLength(1);
  });

  it('confirms again when trades asks again, and moves nothing', async () => {
    const t = await hold();
    await complete(t);
    const calls = vi.mocked(provider.transfer).mock.calls.length;
    await complete(t);
    expect(vi.mocked(provider.transfer).mock.calls).toHaveLength(calls);
    expect(await sent(t, 'payout.released')).toHaveLength(2);
  });

  it('has a database rule against money that does not add up', async () => {
    const t = await hold();
    await expect(
      db.query('UPDATE transfers SET amount = amount + 1 WHERE seller_order_id = $1', [
        t.sellerOrderId,
      ]),
    ).rejects.toThrow(/transfers_adds_up/);
  });
});
