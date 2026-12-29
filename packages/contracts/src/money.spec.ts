import { describe, expect, it } from 'vitest';
import {
  calculateFeeBreakdown,
  convert,
  formatMoney,
  isValidPaidPrice,
  MIN_PAID_PRICE_BDT,
  MIN_PAID_PRICE_USD,
  priceFromUsd,
  splitTax,
} from './money.js';
import { taxRateForCountry } from './tax.js';

describe('money', () => {
  it('converts between USD and BDT in minor units', () => {
    expect(convert(1000, 'USD', 'BDT', 120)).toBe(120_000);
    expect(convert(120_000, 'BDT', 'USD', 120)).toBe(1000);
    expect(convert(123, 'USD', 'USD', 120)).toBe(123);
  });

  it('splits tax out of a tax-inclusive price', () => {
    expect(splitTax(11900, 0.19)).toEqual({ net: 10000, tax: 1900 });
    expect(splitTax(10000, 0)).toEqual({ net: 10000, tax: 0 });
  });

  it('rounds taka prices to whole taka', () => {
    expect(priceFromUsd(1999, 'BDT', 121.37)).toBe(242_600);
    expect(priceFromUsd(1999, 'USD', 121.37)).toBe(1999);
  });

  it('formats dollars and taka', () => {
    expect(formatMoney({ amount: 1999, currency: 'USD' })).toBe('$19.99');
    expect(formatMoney({ amount: 122_000, currency: 'BDT' })).toBe('৳1,220');
    expect(formatMoney({ amount: 9_760, currency: 'BDT' })).toBe('৳97.60');
  });

  it('rejects non-positive exchange rates, NaN/Infinity amounts, and negative tax rates (FUN-10)', () => {
    expect(() => convert(100, 'USD', 'BDT', 0)).toThrow(RangeError);
    expect(() => convert(100, 'BDT', 'USD', -120)).toThrow(RangeError);
    expect(() => convert(Number.NaN, 'USD', 'BDT', 120)).toThrow(RangeError);
    expect(() => splitTax(1000, -0.1)).toThrow(RangeError);
  });

  it('enforces paid fee floor with positive creator net payout and regional VAT rates (BIZ-12)', () => {
    expect(isValidPaidPrice(MIN_PAID_PRICE_USD - 1, 'USD')).toBe(false);
    expect(isValidPaidPrice(MIN_PAID_PRICE_USD, 'USD')).toBe(true);
    expect(isValidPaidPrice(MIN_PAID_PRICE_BDT - 1, 'BDT')).toBe(false);
    expect(isValidPaidPrice(MIN_PAID_PRICE_BDT, 'BDT')).toBe(true);

    const usdMin = calculateFeeBreakdown(MIN_PAID_PRICE_USD, 'USD');
    expect(usdMin.net).toBeGreaterThan(0);
    expect(usdMin.platformFee + usdMin.processingFee + usdMin.net).toBe(MIN_PAID_PRICE_USD);

    const bdtMin = calculateFeeBreakdown(MIN_PAID_PRICE_BDT, 'BDT');
    expect(bdtMin.net).toBeGreaterThan(0);
    expect(bdtMin.platformFee + bdtMin.processingFee + bdtMin.net).toBe(MIN_PAID_PRICE_BDT);

    expect(calculateFeeBreakdown(0, 'USD').net).toBe(0);
    expect(taxRateForCountry('DE')).toBe(0.19);
    expect(taxRateForCountry('bd')).toBe(0.05);
    expect(taxRateForCountry(null)).toBe(0);
  });
});
