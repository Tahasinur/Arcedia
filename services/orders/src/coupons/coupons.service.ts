import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import { convert, priceFromUsd, type Currency } from '@arcedia/contracts';
import { DB, type Database } from '../db/database.module.js';
import { coupons, type Coupon } from '../db/schema.js';

export interface CreateCouponInput {
  code: string;
  discountType: 'percent' | 'fixed_usd';
  discountValue: number;
  minOrderUsd?: number;
  maxUses?: number | null;
  expiresAt?: string | null;
}

export interface EvaluatedCoupon {
  code: string;
  storeId: string | null;
  discountType: 'percent' | 'fixed_usd';
  discountValue: number;
  discountAmount: number;
}

/**
 * Seller & platform promotional coupon engine (BIZ-14) with atomic redemption limits.
 */
@Injectable()
export class CouponsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(storeId: string, input: CreateCouponInput) {
    const code = input.code.trim().toUpperCase();
    if (input.discountType === 'percent' && (input.discountValue < 1 || input.discountValue > 90)) {
      throw new BadRequestException('Percent discount must be between 1% and 90%');
    }
    if (input.discountType === 'fixed_usd' && input.discountValue < 100) {
      throw new BadRequestException('Fixed discount must be at least $1.00 (100 cents)');
    }
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new BadRequestException('Invalid expiresAt date');
    }
    try {
      const [created] = await this.db
        .insert(coupons)
        .values({
          code,
          storeId,
          discountType: input.discountType,
          discountValue: input.discountValue,
          minOrderUsd: input.minOrderUsd ?? 0,
          maxUses: input.maxUses ?? null,
          expiresAt,
        })
        .returning();
      return created;
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        throw new ConflictException('Coupon code already exists');
      }
      throw error;
    }
  }

  listForStore(storeId: string) {
    return this.db
      .select()
      .from(coupons)
      .where(eq(coupons.storeId, storeId))
      .orderBy(desc(coupons.createdAt))
      .limit(100);
  }

  async deactivate(storeId: string, couponId: string) {
    const [updated] = await this.db
      .update(coupons)
      .set({ active: false })
      .where(and(eq(coupons.id, couponId), eq(coupons.storeId, storeId)))
      .returning();
    if (!updated) throw new NotFoundException('Coupon not found');
    return updated;
  }

  private computeDiscount(
    coupon: Coupon,
    currency: Currency,
    fxRate: number,
    storeSubtotals: { storeId: string; subtotal: number }[],
  ): EvaluatedCoupon {
    if (!coupon.active) throw new BadRequestException('Coupon is inactive');
    if (coupon.expiresAt && coupon.expiresAt <= new Date()) {
      throw new BadRequestException('Coupon has expired');
    }
    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
      throw new BadRequestException('Coupon usage limit reached');
    }
    const eligibleSubtotal = coupon.storeId
      ? storeSubtotals
          .filter((s) => s.storeId === coupon.storeId)
          .reduce((n, s) => n + s.subtotal, 0)
      : storeSubtotals.reduce((n, s) => n + s.subtotal, 0);
    if (eligibleSubtotal <= 0) {
      throw new BadRequestException('Coupon does not apply to any items in your cart');
    }
    const eligibleUsd =
      currency === 'USD' ? eligibleSubtotal : convert(eligibleSubtotal, 'BDT', 'USD', fxRate);
    if (eligibleUsd < coupon.minOrderUsd) {
      throw new BadRequestException('Order does not meet coupon minimum');
    }
    const rawDiscount =
      coupon.discountType === 'percent'
        ? Math.round((eligibleSubtotal * coupon.discountValue) / 100)
        : priceFromUsd(coupon.discountValue, currency, fxRate);
    // Cap discount to eligible subtotal so totals never go negative.
    const discountAmount = Math.min(eligibleSubtotal, Math.max(0, rawDiscount));
    return {
      code: coupon.code,
      storeId: coupon.storeId,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      discountAmount,
    };
  }

  async evaluate(
    rawCode: string,
    currency: Currency,
    fxRate: number,
    storeSubtotals: { storeId: string; subtotal: number }[],
  ): Promise<EvaluatedCoupon> {
    const code = rawCode.trim().toUpperCase();
    const [coupon] = await this.db
      .select()
      .from(coupons)
      .where(sql`upper(${coupons.code}) = ${code}`);
    if (!coupon) throw new BadRequestException('Invalid coupon code');
    return this.computeDiscount(coupon, currency, fxRate, storeSubtotals);
  }

  /** Atomically validates & increments `used_count` inside the checkout transaction. */
  async consumeInTx(
    tx: pg.PoolClient,
    rawCode: string,
    currency: Currency,
    fxRate: number,
    storeSubtotals: { storeId: string; subtotal: number }[],
  ): Promise<EvaluatedCoupon> {
    const code = rawCode.trim().toUpperCase();
    const { rows } = await tx.query<{
      id: string;
      code: string;
      store_id: string | null;
      discount_type: 'percent' | 'fixed_usd';
      discount_value: number;
      min_order_usd: number;
      max_uses: number | null;
      used_count: number;
      expires_at: Date | null;
      active: boolean;
      created_at: Date;
    }>('SELECT * FROM coupons WHERE upper(code) = $1 FOR UPDATE', [code]);
    const r = rows[0];
    if (!r) throw new BadRequestException('Invalid coupon code');
    const coupon: Coupon = {
      id: r.id,
      code: r.code,
      storeId: r.store_id,
      discountType: r.discount_type,
      discountValue: r.discount_value,
      minOrderUsd: r.min_order_usd,
      maxUses: r.max_uses,
      usedCount: r.used_count,
      expiresAt: r.expires_at,
      active: r.active,
      createdAt: r.created_at,
    };
    const evaluated = this.computeDiscount(coupon, currency, fxRate, storeSubtotals);
    const { rowCount } = await tx.query(
      `UPDATE coupons SET used_count = used_count + 1
       WHERE id = $1 AND active AND (max_uses IS NULL OR used_count < max_uses)
         AND (expires_at IS NULL OR expires_at > now())`,
      [coupon.id],
    );
    if (!rowCount) throw new BadRequestException('Coupon is no longer redeemable');
    return evaluated;
  }
}
