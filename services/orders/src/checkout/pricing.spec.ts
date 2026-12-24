import { describe, expect, it } from 'vitest';
import type { QuoteLine } from '../clients/catalog.client.js';
import { priceLines } from './pricing.js';

const line: QuoteLine = {
  productId: 'p1',
  sku: 'BOAT',
  quantity: 2,
  available: true,
  reason: null,
  title: 'Boat sprite',
  storeId: 's1',
  storeName: 'Pixel Foundry',
  category: 'art-2d',
  unitPriceUsd: 3917,
};

describe('priceLines', () => {
  it('charges the taka price the creator typed', () => {
    const own = priceLines([{ ...line, unitPriceBdt: 490_000 }], 'BDT', 125.07);
    expect(own.subtotal).toBe(980_000);
  });

  it('converts dollar listings to whole taka, and charges dollars as they are', () => {
    expect(priceLines([line], 'BDT', 125.07).subtotal).toBe(980_000 - 200);
    expect(priceLines([{ ...line, unitPriceBdt: 490_000 }], 'USD', 125.07).subtotal).toBe(7834);
  });
});
