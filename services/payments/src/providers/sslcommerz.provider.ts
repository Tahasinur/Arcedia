import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { CONFIG, type PaymentsConfig } from '../config.js';

export const BDT_CHANNELS = ['bkash', 'nagad', 'rocket', 'sslcommerz_card'] as const;
export type BdtChannel = (typeof BDT_CHANNELS)[number];

export interface SslCommerzInitRequest {
  tranId: string;
  orderId: string;
  amountMinor: number;
  buyerName: string;
  buyerEmail: string;
  channel: BdtChannel;
}

export interface SslCommerzInitResponse {
  sessionKey: string;
  gatewayUrl: string;
  sandbox: boolean;
}

export interface SslCommerzIpnPayload {
  tran_id?: string;
  val_id?: string;
  amount?: string;
  currency?: string;
  status?: string;
  card_type?: string;
  card_no?: string;
  verify_sign?: string;
  verify_key?: string;
  [key: string]: string | undefined;
}

const CHANNEL_MULTI_CARD: Record<BdtChannel, string> = {
  bkash: 'bkash',
  nagad: 'nagad',
  rocket: 'dbblmobilebanking',
  sslcommerz_card: 'visacard,mastercard,amexcard',
};

/**
 * Pluggable Bangladesh BDT payment provider (BIZ-07): integrates SSLCommerz v4 Session,
 * Order Validation, and MD5 IPN signature verification (covering bKash, Nagad, Rocket, and
 * local BDT cards), with a deterministic sandbox fallback when credentials are omitted.
 */
@Injectable()
export class SslCommerzProvider {
  private readonly logger = new Logger(SslCommerzProvider.name);

  constructor(@Inject(CONFIG) private readonly config: PaymentsConfig) {}

  get configured(): boolean {
    return Boolean(this.config.sslcommerzStoreId && this.config.sslcommerzStorePasswd);
  }

  get sandboxMode(): boolean {
    return this.config.sslcommerzSandbox || this.config.simulated;
  }

  private get baseUrl(): string {
    return this.config.sslcommerzSandbox
      ? 'https://sandbox.sslcommerz.com'
      : 'https://securepay.sslcommerz.com';
  }

  async initSession(req: SslCommerzInitRequest): Promise<SslCommerzInitResponse> {
    const amountMajor = (req.amountMinor / 100).toFixed(2);
    if (!this.configured) {
      if (!this.sandboxMode) {
        throw new BadRequestException('SSLCommerz is not configured');
      }
      const sessionKey = `ssl_sandbox_${randomUUID().slice(0, 12)}`;
      return {
        sessionKey,
        gatewayUrl: `${this.config.siteUrl}/en/pay/${req.orderId}?bdt_session=${sessionKey}&channel=${req.channel}`,
        sandbox: true,
      };
    }

    const body = new URLSearchParams({
      store_id: this.config.sslcommerzStoreId!,
      store_passwd: this.config.sslcommerzStorePasswd!,
      total_amount: amountMajor,
      currency: 'BDT',
      tran_id: req.tranId,
      success_url: `${this.config.siteUrl}/en/account/orders/${req.orderId}?paid=1`,
      fail_url: `${this.config.siteUrl}/en/pay/${req.orderId}?status=failed`,
      cancel_url: `${this.config.siteUrl}/en/pay/${req.orderId}?status=cancelled`,
      ipn_url: `${this.config.publicGatewayUrl.replace(/\/+$/, '')}/api/webhooks/sslcommerz/ipn`,
      product_name: `Arcedia Order ${req.orderId.slice(0, 8)}`,
      product_category: 'Digital Goods',
      product_profile: 'non-physical-goods',
      shipping_method: 'NO',
      num_of_item: '1',
      cus_name: req.buyerName || 'Arcedia Buyer',
      cus_email: req.buyerEmail,
      cus_add1: 'Dhaka',
      cus_city: 'Dhaka',
      cus_country: 'Bangladesh',
      cus_phone: '01700000000',
      multi_card_name: CHANNEL_MULTI_CARD[req.channel],
    });

    const res = await fetch(`${this.baseUrl}/gwprocess/v4/api.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      sessionkey?: string;
      GatewayPageURL?: string;
      failedreason?: string;
    };
    if (!res.ok || data.status !== 'SUCCESS' || !data.GatewayPageURL || !data.sessionkey) {
      throw new Error(data.failedreason || `SSLCommerz init failed (HTTP ${res.status})`);
    }
    return {
      sessionKey: data.sessionkey,
      gatewayUrl: data.GatewayPageURL,
      sandbox: this.config.sslcommerzSandbox,
    };
  }

  /**
   * Verifies SSLCommerz IPN `verify_sign` per official specification:
   * sort keys listed in `verify_key` + `store_passwd=md5(store_passwd)`, join with `&`, and MD5.
   */
  verifyIpnSignature(payload: SslCommerzIpnPayload): boolean {
    if (!this.config.sslcommerzStorePasswd) return false;
    if (!payload.verify_sign || !payload.verify_key) return false;
    const keys = payload.verify_key
      .split(',')
      .map((k) => k.trim())
      .filter(
        (k) => Boolean(k) && !['store_passwd', '__proto__', 'constructor', 'prototype'].includes(k),
      );
    if (!keys.includes('tran_id') || !keys.includes('status') || !keys.includes('amount')) {
      return false;
    }

    const passHash = createHash('md5').update(this.config.sslcommerzStorePasswd).digest('hex');
    const pairs: Record<string, string> = Object.create(null);
    for (const k of keys) {
      pairs[k] = Object.prototype.hasOwnProperty.call(payload, k) ? String(payload[k] ?? '') : '';
    }
    // Always bind the server-side hashed secret last so verify_key can never overwrite it.
    pairs['store_passwd'] = passHash;
    const canonical = Object.keys(pairs)
      .sort()
      .map((k) => `${k}=${pairs[k]}`)
      .join('&');
    const expected = createHash('md5').update(canonical).digest('hex');
    const left = Buffer.from(expected, 'utf8');
    const right = Buffer.from(payload.verify_sign.trim().toLowerCase(), 'utf8');
    return left.length === right.length && timingSafeEqual(left, right);
  }

  /** Confirms the transaction directly with SSLCommerz's Order Validation API (binding tran_id + BDT + amount). */
  async validateOrder(
    valId: string,
    expectedTranId: string,
    expectedAmountMinor: number,
  ): Promise<boolean> {
    if (!this.configured) return false;
    const url = new URL(`${this.baseUrl}/validator/api/validationserverAPI.php`);
    url.searchParams.set('val_id', valId);
    url.searchParams.set('store_id', this.config.sslcommerzStoreId!);
    url.searchParams.set('store_passwd', this.config.sslcommerzStorePasswd!);
    url.searchParams.set('format', 'json');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        status?: string;
        tran_id?: string;
        amount?: string;
        currency?: string;
      };
      const validatedMinor = Math.round(Number(data.amount) * 100);
      return (
        (data.status === 'VALID' || data.status === 'VALIDATED') &&
        data.tran_id === expectedTranId &&
        data.currency === 'BDT' &&
        Math.abs(validatedMinor - expectedAmountMinor) <= 100
      );
    } catch (error) {
      this.logger.warn(`SSLCommerz validation failed: ${(error as Error).message}`);
      return false;
    }
  }
}
