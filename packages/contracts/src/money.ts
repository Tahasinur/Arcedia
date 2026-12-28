export const CURRENCIES = ['USD', 'BDT'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Amounts are always integers in the currency's minor unit (cents). */
export interface Money {
  amount: number;
  currency: Currency;
}

/** Converts between currencies with a quoted rate (1 USD = `usdToBdt` BDT). */
export function convert(amount: number, from: Currency, to: Currency, usdToBdt: number): number {
  if (!Number.isFinite(amount)) throw new RangeError('amount must be finite');
  if (from === to) return Math.round(amount);
  if (!Number.isFinite(usdToBdt) || usdToBdt <= 0) {
    throw new RangeError('usdToBdt must be a positive finite number');
  }
  return from === 'USD' ? Math.round(amount * usdToBdt) : Math.round(amount / usdToBdt);
}

/**
 * Splits a tax-inclusive amount into net + tax.
 * `rate` is a fraction, e.g. 0.19.
 */
export function splitTax(grossAmount: number, rate: number): { net: number; tax: number } {
  if (!Number.isFinite(grossAmount)) throw new RangeError('grossAmount must be finite');
  if (!Number.isFinite(rate) || rate < 0) throw new RangeError('rate must be non-negative');
  const net = Math.round(grossAmount / (1 + rate));
  return { net, tax: grossAmount - net };
}

export function formatMoney({ amount, currency }: Money, locale = 'en-US'): string {
  // Taka prices are whole, so "৳1,220" reads better than "৳1,220.00".
  const whole = currency === 'BDT' && amount % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount / 100);
}

/**
 * Shopper-facing price from a USD base price. Taka prices are rounded to whole taka.
 * Catalog (display) and orders (charging) share this rule.
 */
export function priceFromUsd(amountUsd: number, currency: Currency, usdToBdt: number): number {
  const value = convert(amountUsd, 'USD', currency, usdToBdt);
  return currency === 'BDT' ? Math.round(value / 100) * 100 : value;
}
