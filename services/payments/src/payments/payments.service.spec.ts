import { describe, expect, it, vi } from 'vitest';
import { StripeProvider } from '../providers/stripe.provider.js';
import { PaymentsService } from './payments.service.js';

describe('Stripe Connect onboarding & transfer guards', () => {
  it('StripeProvider.onboarding reuses existingAccountId without creating a second account and passes idempotencyKey on create', async () => {
    const provider = new StripeProvider('sk_test_fake', null);
    const createAccount = vi.fn().mockResolvedValue({ id: 'acct_new_1' });
    const createLink = vi.fn().mockResolvedValue({ url: 'https://connect.stripe.test/onboard' });
    (provider as unknown as { stripe: unknown }).stripe = {
      accounts: { create: createAccount },
      accountLinks: { create: createLink },
    };

    const first = await provider.onboarding('store-1', 'a@b.com', 'https://site/payouts');
    expect(first).toEqual({ accountId: 'acct_new_1', url: 'https://connect.stripe.test/onboard' });
    expect(createAccount).toHaveBeenCalledTimes(1);
    expect(createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'express', email: 'a@b.com' }),
      { idempotencyKey: 'account-store-1' },
    );

    const second = await provider.onboarding(
      'store-1',
      'a@b.com',
      'https://site/payouts',
      'acct_new_1',
    );
    expect(second.accountId).toBe('acct_new_1');
    expect(createAccount).toHaveBeenCalledTimes(1); // never called again!
    expect(createLink).toHaveBeenCalledTimes(2);
  });

  it('PaymentsService.sendToCreator refuses transfers when payoutsEnabled is false and returns null on 0-cent USD rounding', async () => {
    const selectAccount = vi.fn();
    const db = {
      select: () => ({ from: () => ({ where: selectAccount }) }),
    };
    const transferFn = vi.fn();
    const provider = { name: 'stripe' as const, transfer: transferFn };
    const orders = { get: vi.fn().mockResolvedValue({ fxRate: 200 }) };
    const svc = new PaymentsService(
      db as never,
      {} as never,
      { siteUrl: 'https://site' } as never,
      provider as never,
      orders as never,
      {} as never,
    );

    const send = (t: unknown) =>
      (svc as unknown as { sendToCreator: (x: unknown) => Promise<string | null> }).sendToCreator(
        t,
      );

    selectAccount.mockResolvedValueOnce([{ providerAccountId: 'acct_1', payoutsEnabled: false }]);
    await expect(
      send({ storeId: 's1', orderId: 'o1', sellerOrderId: 'so1', amount: 500, currency: 'USD' }),
    ).rejects.toThrow(/not ready/);
    expect(transferFn).not.toHaveBeenCalled();

    selectAccount.mockResolvedValueOnce([{ providerAccountId: 'acct_1', payoutsEnabled: true }]);
    const zero = await send({
      storeId: 's1',
      orderId: 'o1',
      sellerOrderId: 'so1',
      amount: 50,
      currency: 'BDT',
    });
    expect(zero).toBeNull();
    expect(transferFn).not.toHaveBeenCalled();
  });
});
