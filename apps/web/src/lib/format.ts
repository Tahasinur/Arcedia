import { formatMoney, type Currency } from '@arcedia/contracts';

export const DEFAULT_TIME_ZONE = process.env.NEXT_PUBLIC_TIMEZONE || 'UTC';

export const money = (amount: number, currency: Currency, locale: string) =>
  formatMoney({ amount, currency }, locale === 'en' ? 'en-US' : 'es-US');

export const discountPercent = (price: number, compareAt: number | null) =>
  compareAt && compareAt > price ? Math.round((1 - price / compareAt) * 100) : 0;

export const dateTime = (
  value: string | Date,
  locale: string,
  timeZone: string = DEFAULT_TIME_ZONE,
) =>
  new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
