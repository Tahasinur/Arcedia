import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listingProblem } from '@arcedia/contracts';
import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  demoId,
  demoOrders,
  demoProducts,
  demoReviews,
  STORES,
  SUBCATEGORY_NAMES,
  USERS,
} from './index.js';

const unique = (list: unknown[]) => new Set(list).size === list.length;

describe('demo data', () => {
  const products = demoProducts();

  it('produces stable RFC 4122 v5 ids', () => {
    expect(demoId('user', 'admin')).toBe(demoId('user', 'admin'));
    expect(demoId('user', 'admin')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('gives every creator eight listings, including commissions', () => {
    expect(products).toHaveLength(64);
    for (const store of STORES) {
      const own = products.filter((p) => p.storeId === store.id);
      expect(own).toHaveLength(8);
      expect(own.some((p) => p.listingType === 'commission')).toBe(true);
    }
  });

  it('follows the same rules as a real listing', () => {
    for (const p of products) {
      expect(listingProblem(p.listingType, p.category, p.details), p.title).toBeNull();
      expect(p.variants).toHaveLength(1);
      expect(p.variants[0].stock).toBeGreaterThan(0);
    }
  });

  it('puts something in every category and subcategory', () => {
    const used = new Set(products.map((p) => p.subcategory));
    for (const c of CATEGORIES)
      for (const s of c.subcategories) {
        expect(used.has(s), s).toBe(true);
        expect(SUBCATEGORY_NAMES[s]).toBeDefined();
      }
  });

  it('marks sale prices below the earlier price', () => {
    const sale = products.filter((p) => p.compareAtUsd);
    expect(sale.length).toBeGreaterThan(8);
    expect(sale.every((p) => p.priceUsd < p.compareAtUsd!)).toBe(true);
  });

  it('has unique slugs, SKUs, users and reviews, and ratings that differ', () => {
    expect(unique(products.map((p) => p.slug))).toBe(true);
    expect(unique(products.map((p) => p.variants[0].sku))).toBe(true);
    expect(unique(USERS.map((u) => u.email))).toBe(true);
    const reviews = demoReviews();
    expect(reviews).toEqual(demoReviews());
    expect(unique(reviews.map((r) => r.id))).toBe(true);
    expect(new Set(reviews.map((r) => r.rating))).toEqual(new Set([2, 3, 4, 5]));
  });

  it('has artwork for every listing', () => {
    const folder = fileURLToPath(new URL('../../../apps/web/public', import.meta.url));
    const missing = products.flatMap((p) => p.images).filter((i) => !existsSync(folder + i));
    expect(missing).toEqual([]);
  });
});

describe('demo orders', () => {
  const orders = demoOrders();

  it('is deterministic and only sells listings that already existed', () => {
    expect(orders).toEqual(demoOrders());
    expect(orders).toHaveLength(80);
    const created = new Map(demoProducts().map((p) => [p.id, p.createdAt]));
    expect(orders.every((o) => o.lines.every((l) => created.get(l.productId)! < o.createdAt))).toBe(
      true,
    );
  });

  it('gives every line its own trade and shows every state once paid', () => {
    const lines = orders.flatMap((o) => o.lines);
    expect(new Set(lines.map((l) => l.sellerOrderId)).size).toBe(lines.length);
    expect(new Set(lines.map((l) => l.tradeReference)).size).toBe(lines.length);
    expect(new Set(lines.map((l) => l.state))).toEqual(
      new Set(['in_progress', 'reviewing', 'disputed', 'completed', 'refunded']),
    );
    // Assets are ready-made, so nobody waits for the creator to make them.
    expect(lines.some((l) => l.listingType === 'asset' && l.state === 'in_progress')).toBe(false);
  });

  it('orders commissions once and with a brief', () => {
    const withCommission = orders.filter((o) =>
      o.lines.some((l) => l.listingType === 'commission'),
    );
    expect(withCommission.length).toBeGreaterThan(5);
    for (const o of orders) {
      const commissions = o.lines.filter((l) => l.listingType === 'commission');
      expect(Boolean(o.brief)).toBe(commissions.length > 0);
      expect(commissions.every((l) => l.quantity === 1)).toBe(true);
    }
  });
});
