import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import {
  BUYER,
  ORDER_ID,
  orderState,
  resetDatabase,
  SELLER_ORDER_A,
  SELLER_ORDER_B,
  STORE_A,
  token,
} from './setup-env.js';

describe('Payments service (e2e)', () => {
  let app: INestApplication;
  let db: pg.Client;
  let buyer: string;
  let service: import('../src/payments/payments.service.js').PaymentsService;
  const http = () => request(app.getHttpServer());
  const card = (number: string) => ({ number, expMonth: 12, expYear: 2031, cvc: '123' });
  const events = async (type: string) =>
    (
      await db.query(
        `SELECT payload->'data' AS data FROM outbox WHERE payload->>'type' = $1 ORDER BY id`,
        [type],
      )
    ).rows.map((r) => r.data);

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
    db = new pg.Client({ connectionString: process.env.PAYMENTS_DATABASE_URL });
    await db.connect();
    buyer = await token(BUYER);
  });

  afterAll(async () => {
    await db?.end();
    await app?.close();
  });

  it('only lets the buyer pay their own order', async () => {
    const other = await token('0f3a5c1e-9999-4a1b-8c1d-000000000009');
    await http()
      .post('/payments/intents')
      .set('Authorization', `Bearer ${other}`)
      .send({ orderId: ORDER_ID })
      .expect(403);
  });

  it('declines, then accepts a retry, holding the money of each trade', async () => {
    const intent = await http()
      .post('/payments/intents')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ orderId: ORDER_ID })
      .expect(201);
    expect(intent.body).toMatchObject({
      provider: 'mock',
      status: 'requires_payment',
      amount: 30_000_000,
    });

    const declined = await http()
      .post(`/payments/${intent.body.id}/confirm-test`)
      .set('Authorization', `Bearer ${buyer}`)
      .send(card('4000000000000002'))
      .expect(200);
    expect(declined.body).toMatchObject({ status: 'failed', failureReason: 'card_declined' });
    expect(await events('payment.failed')).toHaveLength(1);

    const retry = await http()
      .post('/payments/intents')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ orderId: ORDER_ID })
      .expect(201);
    const paid = await http()
      .post(`/payments/${retry.body.id}/confirm-test`)
      .set('Authorization', `Bearer ${buyer}`)
      .send(card('4242 4242 4242 4242'))
      .expect(200);
    expect(paid.body).toMatchObject({
      status: 'succeeded',
      card: { brand: 'visa', last4: '4242' },
    });
    expect(await events('payment.succeeded')).toHaveLength(1);

    const { rows } = await db.query(
      'SELECT seller_order_id, amount, commission, status FROM transfers ORDER BY gross DESC',
    );
    expect(rows).toEqual([
      {
        seller_order_id: SELLER_ORDER_A,
        amount: 18_400_000,
        commission: 1_600_000,
        status: 'held',
      },
      { seller_order_id: SELLER_ORDER_B, amount: 9_200_000, commission: 800_000, status: 'held' },
    ]);
  });

  it('does not charge twice', async () => {
    const payment = await http()
      .get(`/payments/orders/${ORDER_ID}`)
      .set('Authorization', `Bearer ${buyer}`)
      .expect(200);
    await http()
      .post(`/payments/${payment.body.id}/confirm-test`)
      .set('Authorization', `Bearer ${buyer}`)
      .send(card('4242424242424242'))
      .expect(409);
  });

  const trade = (sellerOrderId: string, tradeId: string) => ({
    tradeId,
    orderId: ORDER_ID,
    sellerOrderId,
    storeId: STORE_A,
    buyerId: BUYER,
    title: 'Custom character',
    version: 4,
  });

  it('pays a creator only when their trade is completed', async () => {
    await service.release(SELLER_ORDER_A);
    const statuses = async () =>
      (await db.query('SELECT status FROM transfers ORDER BY gross DESC')).rows.map(
        (r) => r.status,
      );
    expect(await statuses()).toEqual(['held', 'held']);
    await service.onTradeCompleted({
      ...trade(SELLER_ORDER_A, 't-a'),
      state: 'completed',
      reason: 'approve',
      refundAmount: 0,
    });
    expect(await statuses()).toEqual(['released', 'held']);
    const seller = await token(
      '0f3a5c1e-4444-4a1b-8c1d-000000000004',
      ['buyer', 'seller'],
      STORE_A,
    );
    const payouts = await http()
      .get('/seller/payouts')
      .set('Authorization', `Bearer ${seller}`)
      .expect(200);
    expect(payouts.body.totals).toMatchObject([{ currency: 'BDT', released: 18_400_000, held: 0 }]);
  });

  it('refunds only what is still held when a paid order gets cancelled', async () => {
    orderState.status = 'cancelled';
    await service.onOrderCancelled(ORDER_ID);
    await service.onOrderCancelled(ORDER_ID);
    expect(await events('refund.succeeded')).toEqual([
      {
        orderId: ORDER_ID,
        sellerOrderId: SELLER_ORDER_B,
        amount: 10_000_000,
        refundedTotal: 10_000_000,
        currency: 'BDT',
      },
    ]);
    const payment = await http()
      .get(`/payments/orders/${ORDER_ID}`)
      .set('Authorization', `Bearer ${buyer}`);
    expect(payment.body).toMatchObject({ status: 'partially_refunded', refunded: 10_000_000 });
  });

  it('enables payouts for sellers in simulated mode via outbox and reuses the account on repeat onboarding', async () => {
    const seller = await token(
      '0f3a5c1e-4444-4a1b-8c1d-000000000004',
      ['buyer', 'seller'],
      STORE_A,
    );
    const res = await http()
      .post('/seller/payouts/onboarding')
      .set('Authorization', `Bearer ${seller}`)
      .expect(200);
    expect(res.body).toEqual({ url: null, payoutsEnabled: true });
    expect(await events('store.payouts_enabled')).toHaveLength(1);

    const before = await db.query(
      'SELECT provider_account_id, payouts_enabled FROM connected_accounts WHERE store_id = $1',
      [STORE_A],
    );
    const repeat = await http()
      .post('/seller/payouts/onboarding')
      .set('Authorization', `Bearer ${seller}`)
      .expect(200);
    expect(repeat.body).toEqual({ url: null, payoutsEnabled: true });
    const after = await db.query(
      'SELECT provider_account_id, payouts_enabled FROM connected_accounts WHERE store_id = $1',
      [STORE_A],
    );
    expect(after.rows).toEqual(before.rows);
    // Repeat onboarding on an already-enabled store must not emit a duplicate outbox event.
    expect(await events('store.payouts_enabled')).toHaveLength(1);
  });

  it('rejects Stripe webhooks when Stripe is not configured', async () => {
    await http().post('/webhooks/stripe').set('stripe-signature', 'x').send({}).expect(400);
  });

  it('completes a Bangladesh BDT bKash/SSLCommerz sandbox payment, freezes held payouts on chargeback, and saves cross-border KYC payout profile (BIZ-07/08)', async () => {
    orderState.status = 'pending_payment';
    await db.query('TRUNCATE payments, transfers, refunds, chargebacks, outbox CASCADE');
    const seller = await token(
      '0f3a5c1e-4444-4a1b-8c1d-000000000004',
      ['buyer', 'seller'],
      STORE_A,
    );

    const init = await http()
      .post('/payments/bdt/init')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ orderId: ORDER_ID, channel: 'bkash' })
      .expect(200);
    expect(init.body).toMatchObject({ provider: 'sslcommerz', channel: 'bkash', sandbox: true });

    const done = await http()
      .post(`/payments/${init.body.paymentId}/confirm-bdt-sandbox`)
      .set('Authorization', `Bearer ${buyer}`)
      .send({ channel: 'bkash', phone: '01711223344' })
      .expect(200);
    expect(done.body).toMatchObject({
      status: 'succeeded',
      card: { brand: 'bkash', last4: '3344' },
    });

    // Chargeback freezes held transfers until won
    const [pRow] = (
      await db.query<{ provider_ref: string }>('SELECT provider_ref FROM payments WHERE id = $1', [
        init.body.paymentId,
      ])
    ).rows;
    await service.handleChargeback(pRow.provider_ref, 'dp_test_cb_1', 35_000, 'BDT', 'fraudulent');
    const frozen = await db.query<{ frozen: boolean }>(
      'SELECT frozen FROM transfers WHERE order_id = $1',
      [ORDER_ID],
    );
    expect(frozen.rows.every((r) => r.frozen)).toBe(true);
    expect(await events('payment.chargeback_opened')).toHaveLength(1);

    // Winning the chargeback unfreezes the held transfers cleanly
    await service.closeChargeback('dp_test_cb_1', true);
    const unfrozen = await db.query<{ frozen: boolean }>(
      'SELECT frozen FROM transfers WHERE order_id = $1',
      [ORDER_ID],
    );
    expect(unfrozen.rows.every((r) => !r.frozen)).toBe(true);

    // Cross-border Payoneer + W-8BEN KYC profile for Bangladesh creator + admin KYC review
    const profile = await http()
      .put('/seller/payouts/profile')
      .set('Authorization', `Bearer ${seller}`)
      .send({
        payoutMethod: 'payoneer',
        payoutDestination: 'studio@bangladesh-dev.com',
        country: 'BD',
        taxFormType: 'W-8BEN',
        taxIdLast4: '9876',
      })
      .expect(200);
    expect(profile.body).toMatchObject({
      payoutMethod: 'payoneer',
      country: 'BD',
      taxFormType: 'W-8BEN',
      kycStatus: 'verified',
      payoutsEnabled: true,
    });

    const admin = await token('0f3a5c1e-4444-4a1b-8c1d-000000000099', ['buyer', 'admin']);
    const reviewed = await http()
      .put(`/admin/payouts/${STORE_A}/kyc`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ status: 'verified' })
      .expect(200);
    expect(reviewed.body).toEqual({
      storeId: STORE_A,
      kycStatus: 'verified',
      payoutsEnabled: true,
    });
  });
});
