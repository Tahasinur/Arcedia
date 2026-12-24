import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { MockProvider } from '../src/providers/mock.provider.js';
import { PaymentProvider } from '../src/providers/payment-provider.js';
import { StripeProvider } from '../src/providers/stripe.provider.js';
import { BUYER, ORDER_ID, orderState, resetDatabase } from './setup-env.js';

/** Stripe's side of the story, replayed without calling Stripe. */
describe('Stripe webhooks (e2e)', () => {
  let app: INestApplication;
  let db: pg.Client;
  let controller: import('../src/webhooks/stripe-webhook.controller.js').StripeWebhookController;
  let service: import('../src/payments/payments.service.js').PaymentsService;
  let event: object;
  const refunds: number[] = [];
  const cancelled: string[] = [];

  beforeAll(async () => {
    await resetDatabase();
    process.env.SEED_DEMO_DATA = 'false';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const stripe = Object.assign(Object.create(StripeProvider.prototype), {
      name: 'stripe',
      parseWebhook: () => event,
      cancelIntent: async (ref: string) => void cancelled.push(ref),
      refund: async (_: string, amount: number) => (refunds.push(amount), { ref: 're_1' }),
    });
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PaymentProvider)
      .useValue(stripe)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    controller = app.get(
      (await import('../src/webhooks/stripe-webhook.controller.js')).StripeWebhookController,
    );
    service = app.get((await import('../src/payments/payments.service.js')).PaymentsService);
    db = new pg.Client({ connectionString: process.env.PAYMENTS_DATABASE_URL });
    await db.connect();
  });

  beforeEach(async () => {
    refunds.length = cancelled.length = 0;
    orderState.status = 'pending_payment';
    await db.query('TRUNCATE payments, transfers, refunds, webhook_events, outbox CASCADE');
    await db.query(
      `INSERT INTO payments (order_id, buyer_id, provider, provider_ref, amount, currency)
       VALUES ($1, $2, 'stripe', 'pi_1', 30000000, 'BDT')`,
      [ORDER_ID, BUYER],
    );
  });

  afterAll(async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    await db?.end();
    await app?.close();
  });

  const send = (id: string, type: string) => {
    event = { id, type, data: { object: { id: 'pi_1', payment_method_types: ['link'] } } };
    return controller.handle({ rawBody: Buffer.from('') } as never, 'signature');
  };
  const status = async () => (await db.query('SELECT status FROM payments')).rows[0].status;

  it('counts a payment that Stripe sends again after we failed to handle it', async () => {
    const broken = vi.spyOn(service, 'succeed').mockRejectedValueOnce(new Error('database down'));
    await expect(send('evt_1', 'payment_intent.succeeded')).rejects.toThrow('database down');
    broken.mockRestore();
    expect(await send('evt_1', 'payment_intent.succeeded')).toEqual({ received: true });
    expect(await status()).toBe('succeeded');
    expect(await send('evt_1', 'payment_intent.succeeded')).toMatchObject({ duplicate: true });
  });

  it('counts a payment that succeeds after a declined try', async () => {
    await send('evt_1', 'payment_intent.payment_failed');
    expect(await status()).toBe('failed');
    await send('evt_2', 'payment_intent.succeeded');
    expect(await status()).toBe('succeeded');
    await send('evt_3', 'payment_intent.payment_failed');
    expect(await status()).toBe('succeeded');
  });

  it('refunds a payment that arrives after the order was cancelled', async () => {
    await service.onOrderCancelled(ORDER_ID);
    expect(cancelled).toEqual(['pi_1']);
    await send('evt_1', 'payment_intent.succeeded');
    expect(await status()).toBe('succeeded');
    await service.onOrderCancelled(ORDER_ID); // orders announces the cancellation again
    expect(refunds.sort((a, b) => a - b)).toEqual([10_000_000, 20_000_000]);
    expect(await status()).toBe('refunded');
  });
});

describe('choosing the payment processor', () => {
  const choose = async (changes: object) => {
    const { AppModule } = await import('../src/app.module.js');
    const { config } = await import('../src/config.js');
    const providers = Reflect.getMetadata('providers', AppModule) as {
      provide?: unknown;
      useFactory?: (c: object) => unknown;
    }[];
    return providers.find((p) => p.provide === PaymentProvider)!.useFactory!({
      ...config(),
      ...changes,
    });
  };

  it('pretends to charge only when told to, and never with a live key', async () => {
    expect(await choose({ simulated: true })).toBeInstanceOf(MockProvider);
    await expect(choose({ simulated: false })).rejects.toThrow(/SIMULATED_PAYMENTS/);
    const live = ['sk', 'live', 'x'].join('_');
    await expect(choose({ simulated: true, stripeSecretKey: live })).rejects.toThrow(/test key/);
  });
});
