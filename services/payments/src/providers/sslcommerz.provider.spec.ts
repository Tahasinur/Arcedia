import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { PaymentsConfig } from '../config.js';
import { SslCommerzWebhookController } from '../webhooks/sslcommerz-webhook.controller.js';
import { SslCommerzProvider } from './sslcommerz.provider.js';

function makeConfig(overrides: Partial<PaymentsConfig> = {}): PaymentsConfig {
  return {
    port: 4004,
    databaseUrl: '',
    redisUrl: 'disabled',
    internalKey: 'test-key',
    jwksUrl: '',
    ordersUrl: '',
    simulated: true,
    stripeSecretKey: undefined,
    stripePublishableKey: undefined,
    stripeWebhookSecret: undefined,
    sslcommerzStoreId: undefined,
    sslcommerzStorePasswd: undefined,
    sslcommerzSandbox: true,
    siteUrl: 'https://arcedia.test',
    publicGatewayUrl: 'https://api.arcedia.test',
    seed: false,
    consumeEvents: false,
    ...overrides,
  };
}

describe('SslCommerzProvider (BIZ-07)', () => {
  it('creates a deterministic sandbox session when credentials are not configured', async () => {
    const provider = new SslCommerzProvider(makeConfig());
    const session = await provider.initSession({
      tranId: 'ssl_ord_123',
      orderId: 'ord-123',
      amountMinor: 35_000,
      buyerName: 'Tariq',
      buyerEmail: 'tariq@example.com',
      channel: 'bkash',
    });
    expect(session.sandbox).toBe(true);
    expect(session.sessionKey).toMatch(/^ssl_sandbox_/);
    expect(session.gatewayUrl).toContain('channel=bkash');
  });

  it('verifies official SSLCommerz MD5 IPN signatures and rejects tampered payloads', () => {
    const storePass = 'sandbox-secret-pass';
    const provider = new SslCommerzProvider(
      makeConfig({ sslcommerzStoreId: 'arcedia_test', sslcommerzStorePasswd: storePass }),
    );
    const passHash = createHash('md5').update(storePass).digest('hex');
    const canonical = `amount=350.00&currency=BDT&status=VALID&store_passwd=${passHash}&tran_id=ssl_1`;
    const validSign = createHash('md5').update(canonical).digest('hex');

    expect(
      provider.verifyIpnSignature({
        tran_id: 'ssl_1',
        amount: '350.00',
        currency: 'BDT',
        status: 'VALID',
        verify_key: 'tran_id,amount,currency,status',
        verify_sign: validSign,
      }),
    ).toBe(true);

    expect(
      provider.verifyIpnSignature({
        tran_id: 'ssl_1',
        amount: '1.00',
        currency: 'BDT',
        status: 'VALID',
        verify_key: 'tran_id,amount,currency,status',
        verify_sign: validSign,
      }),
    ).toBe(false);
    // Attacker attempting to overwrite store_passwd via verify_key must be rejected
    const attackerPass = 'attacker-known';
    const forgedCanonical = `amount=350.00&status=VALID&store_passwd=${attackerPass}&tran_id=ssl_1`;
    const forgedSign = createHash('md5').update(forgedCanonical).digest('hex');
    expect(
      provider.verifyIpnSignature({
        tran_id: 'ssl_1',
        amount: '350.00',
        status: 'VALID',
        store_passwd: attackerPass,
        verify_key: 'tran_id,amount,status,store_passwd',
        verify_sign: forgedSign,
      }),
    ).toBe(false);
  });

  it('validates BDT amount, tran_id binding, and status via Order Validation API', async () => {
    const provider = new SslCommerzProvider(
      makeConfig({ sslcommerzStoreId: 'arcedia_test', sslcommerzStorePasswd: 'pass' }),
    );
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: 'VALID', tran_id: 'ssl_1', amount: '350.00', currency: 'BDT' }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'VALID',
            tran_id: 'ssl_other',
            amount: '350.00',
            currency: 'BDT',
          }),
          { status: 200 },
        ),
      );
    try {
      expect(await provider.validateOrder('val_1', 'ssl_1', 35_000)).toBe(true);
      expect(await provider.validateOrder('val_1', 'ssl_1', 35_000)).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('SslCommerzWebhookController verifies IPN signature, deduplicates, and credits payment', async () => {
    const storePass = 'secret-ipn';
    const provider = new SslCommerzProvider(
      makeConfig({ sslcommerzStoreId: 'arcedia_test', sslcommerzStorePasswd: storePass }),
    );
    const passHash = createHash('md5').update(storePass).digest('hex');
    const canonical = `amount=350.00&currency=BDT&status=VALID&store_passwd=${passHash}&tran_id=ssl_t1`;
    const validSign = createHash('md5').update(canonical).digest('hex');

    const succeed = vi.fn().mockResolvedValue(undefined);
    const fail = vi.fn().mockResolvedValue(undefined);
    const where = vi
      .fn()
      .mockResolvedValueOnce([]) // not yet seen
      .mockResolvedValueOnce([
        { id: 'pay-1', amount: 35_000, provider: 'sslcommerz', currency: 'BDT' },
      ]) // payment found
      .mockResolvedValueOnce([{ id: 'ssl_val_1' }]); // duplicate on 2nd call
    const db = {
      select: () => ({ from: () => ({ where }) }),
      insert: () => ({
        values: () => ({ onConflictDoNothing: vi.fn().mockResolvedValue(undefined) }),
      }),
    };
    vi.spyOn(provider, 'validateOrder').mockResolvedValue(true);

    const ctrl = new SslCommerzWebhookController(db as never, provider, { succeed, fail } as never);
    await expect(ctrl.handleIpn({ tran_id: 'ssl_t1', verify_sign: 'bad' })).rejects.toThrow(
      BadRequestException,
    );

    const payload = {
      tran_id: 'ssl_t1',
      val_id: 'val_1',
      amount: '350.00',
      currency: 'BDT',
      status: 'VALID',
      card_type: 'BKASH-BKash',
      card_no: '01711223344',
      verify_key: 'tran_id,amount,currency,status',
      verify_sign: validSign,
    };
    expect(await ctrl.handleIpn(payload)).toEqual({ received: true });
    expect(succeed).toHaveBeenCalledWith('ssl_t1', { brand: 'BKASH-BKash', last4: '3344' });
    expect(await ctrl.handleIpn(payload)).toEqual({ received: true, duplicate: true });
  });
});
