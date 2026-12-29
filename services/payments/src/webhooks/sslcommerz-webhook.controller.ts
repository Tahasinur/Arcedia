import { BadRequestException, Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { eq } from 'drizzle-orm';
import { Public } from '@arcedia/service-kit';
import { DB, type Database } from '../db/database.module.js';
import { payments, webhookEvents } from '../db/schema.js';
import { PaymentsService } from '../payments/payments.service.js';
import { SslCommerzProvider, type SslCommerzIpnPayload } from '../providers/sslcommerz.provider.js';

/**
 * SSLCommerz → Arcedia IPN webhook (BIZ-07). Verifies MD5 `verify_sign` + Order Validation API
 * before crediting a BDT bKash/Nagad/Rocket/card payment.
 */
@Controller('webhooks/sslcommerz')
export class SslCommerzWebhookController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly sslcommerz: SslCommerzProvider,
    private readonly payments: PaymentsService,
  ) {}

  @Public()
  @Post('ipn')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async handleIpn(@Body() payload: SslCommerzIpnPayload) {
    if (!this.sslcommerz.configured) {
      throw new BadRequestException('SSLCommerz is not configured');
    }
    if (!this.sslcommerz.verifyIpnSignature(payload)) {
      throw new BadRequestException('Invalid SSLCommerz IPN signature');
    }
    const tranId = payload.tran_id?.trim();
    const valId = payload.val_id?.trim();
    const status = payload.status?.trim().toUpperCase();
    if (!tranId || !status) throw new BadRequestException('Missing tran_id or status');
    const isSuccess = status === 'VALID' || status === 'VALIDATED';
    if (isSuccess && !valId) throw new BadRequestException('Missing val_id');

    const eventId = valId ? `ssl_${valId}` : `ssl_${tranId}_${status.toLowerCase()}`;
    const [seen] = await this.db
      .select({ id: webhookEvents.id })
      .from(webhookEvents)
      .where(eq(webhookEvents.id, eventId));
    if (seen) return { received: true, duplicate: true };

    const [payment] = await this.db.select().from(payments).where(eq(payments.providerRef, tranId));
    if (!payment || payment.provider !== 'sslcommerz' || payment.currency !== 'BDT') {
      throw new BadRequestException('Unknown SSLCommerz BDT transaction reference');
    }

    if (isSuccess) {
      const ok = await this.sslcommerz.validateOrder(valId!, tranId, payment.amount);
      if (!ok) throw new BadRequestException('SSLCommerz order validation failed');
      const brand = (payload.card_type || 'sslcommerz').slice(0, 20);
      const last4 = (payload.card_no || '0000').replace(/\D/g, '').slice(-4).padStart(4, '0');
      await this.payments.succeed(tranId, { brand, last4 });
    } else if (status === 'FAILED' || status === 'CANCELLED') {
      await this.payments.fail(tranId, status.toLowerCase());
    }

    await this.db
      .insert(webhookEvents)
      .values({ id: eventId, type: `sslcommerz.${status.toLowerCase()}` })
      .onConflictDoNothing();
    return { received: true };
  }
}
