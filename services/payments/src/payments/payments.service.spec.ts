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
      {} as never,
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

  it('computes exact BigInt commission rounding on large BDT refunds without Float64 drift (DATA-03)', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const tx = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes('UPDATE refunds SET status')) return { rowCount: 1, rows: [] };
        if (sql.includes('SELECT gross, commission, refunded FROM transfers')) {
          // 3_000_000_000 poisha gross (> 2^31), 240_000_000 commission (8%)
          return {
            rowCount: 1,
            rows: [{ gross: '3000000000', commission: '240000000', refunded: '0' }],
          };
        }
        if (sql.includes('SELECT order_id AS "orderId"')) {
          return {
            rowCount: 1,
            rows: [
              { orderId: 'o1', sellerOrderId: 'so1', refunded: 1_500_000_001, currency: 'BDT' },
            ],
          };
        }
        return { rowCount: 1, rows: [] };
      }),
    };
    const svc = new PaymentsService(
      {} as never,
      {} as never,
      { siteUrl: 'https://site' } as never,
      { name: 'mock' } as never,
      {} as never,
      {} as never,
      {
        build: vi.fn((type: string, data: unknown) => ({
          id: 'evt-1',
          type,
          data,
          occurredAt: new Date().toISOString(),
          source: 'payments',
        })),
      } as never,
    );
    await (
      svc as unknown as {
        recordRefund: (t: unknown, r: unknown, ref: string) => Promise<void>;
      }
    ).recordRefund(
      tx,
      {
        id: 'rf-1',
        paymentId: 'p-1',
        sellerOrderId: 'so-1',
        amount: 1_500_000_001,
        reason: 'dispute',
        sourceId: 'src-1',
      },
      're_1',
    );
    const updateTransfer = queries.find((q) => q.sql.includes('UPDATE transfers SET refunded'));
    // Exact: round(240_000_000 * 1_499_999_999 / 3_000_000_000) = 120_000_000 (0.08 * 1_499_999_999 = 119_999_999.92)
    expect(updateTransfer?.params[2]).toBe(120_000_000);
    expect(updateTransfer?.params[3]).toBe(1_499_999_999 - 120_000_000);
  });
});
