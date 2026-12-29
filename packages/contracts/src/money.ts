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

/**
 * Commercial minimum paid listing price floor (BIZ-12): prevents micro-transactions from going
 * negative-margin after Stripe ($0.30 + 2.9%) or SSLCommerz/bKash (2.5%) processing fees.
 */
export const MIN_PAID_PRICE_USD = 300; // $3.00
export const MIN_PAID_PRICE_BDT = 35_000; // ৳350.00
export const PLATFORM_FEE_RATE = 0.08;

export function minPaidPrice(currency: Currency): number {
  return currency === 'BDT' ? MIN_PAID_PRICE_BDT : MIN_PAID_PRICE_USD;
}

export function isValidPaidPrice(amount: number, currency: Currency): boolean {
  return Number.isInteger(amount) && amount >= minPaidPrice(currency);
}

/**
 * Computes platform commission, estimated processor fee, and creator net payout in minor units.
 * Guarantees `net >= 0` for any paid item meeting the minimum price floor.
 */
export function calculateFeeBreakdown(
  gross: number,
  currency: Currency,
  platformRate = PLATFORM_FEE_RATE,
): { gross: number; platformFee: number; processingFee: number; net: number } {
  if (!Number.isInteger(gross) || gross < 0)
    throw new RangeError('gross must be a non-negative int');
  if (gross === 0) return { gross: 0, platformFee: 0, processingFee: 0, net: 0 };
  const platformFee = Math.round(gross * platformRate);
  const processingFee =
    currency === 'BDT'
      ? Math.round(gross * 0.025) // SSLCommerz / bKash standard BDT gateway fee (~2.5%)
      : Math.round(gross * 0.029) + 30; // Stripe standard card fee (2.9% + $0.30)
  const net = Math.max(0, gross - platformFee - processingFee);
  return { gross, platformFee, processingFee, net };
}
