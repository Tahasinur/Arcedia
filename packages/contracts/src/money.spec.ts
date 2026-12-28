import { describe, expect, it } from 'vitest';
import { convert, formatMoney, priceFromUsd, splitTax } from './money.js';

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
});
