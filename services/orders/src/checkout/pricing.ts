import {
  priceFromUsd,
  splitTax,
  TAX_RATE,
  type Currency,
  type ListingType,
} from '@arcedia/contracts';
import type { QuoteLine } from '../clients/catalog.client.js';

export interface PricedLine {
  productId: string;
  sku: string;
  title: string;
  image: string | null;
  options: Record<string, string>;
  category: string;
  listingType: ListingType;
  deliveryDays: number | null;
  revisions: number | null;
  license: 'personal' | 'commercial';
  assetVersion: string;
  requireAcceptance: boolean;
  quantity: number;
  unitPrice: number;
  unitPriceUsd: number;
  taxRate: number;
  total: number;
  available: boolean;
  stock: number;
}

export interface StoreGroup {
  storeId: string;
  storeName: string;
  lines: PricedLine[];
  subtotal: number;
  tax: number;
}

/**
 * Prices every line in the buyer's currency and groups them by store for the cart and checkout
 * pages. Each line then becomes its own seller order.
 */
export function priceLines(quote: QuoteLine[], currency: Currency, usdToBdt: number) {
  const groups = new Map<string, StoreGroup>();
  const unavailable: { productId: string; sku: string; reason: string }[] = [];
  for (const q of quote) {
    if (!q.title || q.unitPriceUsd === undefined) {
      unavailable.push({ productId: q.productId, sku: q.sku, reason: q.reason ?? 'not_found' });
      continue;
    }
    const unitPrice =
      currency === 'BDT' && q.unitPriceBdt != null
        ? q.unitPriceBdt
        : priceFromUsd(q.unitPriceUsd, currency, usdToBdt);
    const total = unitPrice * q.quantity;
    const line: PricedLine = {
      productId: q.productId,
      sku: q.sku,
      title: q.title,
      image: q.image ?? null,
      options: q.options ?? {},
      category: q.category!,
      listingType: q.listingType ?? 'asset',
      deliveryDays: q.deliveryDays ?? null,
      revisions: q.revisions ?? null,
      license: q.license ?? 'personal',
      assetVersion: q.assetVersion ?? '1.0.0',
      requireAcceptance: Boolean(q.requireAcceptance),
      quantity: q.quantity,
      unitPrice,
      unitPriceUsd: q.unitPriceUsd,
      taxRate: TAX_RATE,
      total,
      available: q.available,
      stock: q.stock ?? 0,
    };
    if (!q.available)
      unavailable.push({
        productId: q.productId,
        sku: q.sku,
        reason: q.reason ?? 'insufficient_stock',
      });
    const group = groups.get(q.storeId!) ?? {
      storeId: q.storeId!,
      storeName: q.storeName!,
      lines: [],
      subtotal: 0,
      tax: 0,
    };
    group.lines.push(line);
    group.subtotal += total;
    group.tax += splitTax(total, TAX_RATE).tax;
    groups.set(q.storeId!, group);
  }
  const stores = [...groups.values()];
  return {
    stores,
    unavailable,
    subtotal: stores.reduce((n, g) => n + g.subtotal, 0),
    tax: stores.reduce((n, g) => n + g.tax, 0),
    /** Commissions need a brief from the buyer at checkout. */
    needsBrief: stores.some((g) => g.lines.some((l) => l.listingType === 'commission')),
    count: stores.reduce((n, g) => n + g.lines.reduce((m, l) => m + l.quantity, 0), 0),
  };
}
