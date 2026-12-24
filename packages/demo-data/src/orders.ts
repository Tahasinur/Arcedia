import type { ListingType } from '@arcedia/contracts';
import { demoId } from './ids.js';
import { BUYERS } from './people.js';
import { demoProducts, type DemoProduct } from './products.js';
import { prng } from './random.js';

export type DemoOrderStatus = 'delivered' | 'shipped' | 'paid';

export interface DemoOrderLine {
  productId: string;
  sku: string;
  title: string;
  image: string | null;
  options: Record<string, string>;
  category: string;
  listingType: ListingType;
  storeId: string;
  quantity: number;
  unitPriceUsd: number;
}

export interface DemoOrder {
  id: string;
  number: number;
  buyerId: string;
  buyerEmail: string;
  buyerName: string;
  /** Present when the order contains a commission. */
  brief: string | null;
  createdAt: string;
  status: DemoOrderStatus;
  lines: DemoOrderLine[];
}

const DAY = 86_400_000;

const BRIEFS = [
  'A small platformer about a lighthouse keeper. Warm colors, friendly mood, 32×32 characters.',
  'Turn-based game set on a night train. I will send screenshots and the palette by message.',
  'Farming game on floating islands. It should feel calm and work on phones.',
];

/**
 * 80 past orders over the 90 days before a fixed date, so dashboards, sales charts, reviews
 * ("verified purchase") and payouts have history.
 */
export function demoOrders(count = 80, now = Date.UTC(2026, 11, 20)): DemoOrder[] {
  const random = prng(2026);
  const products = demoProducts();
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  return Array.from({ length: count }, (_, i): DemoOrder => {
    const buyer = BUYERS[i % BUYERS.length];
    // The last few orders are recent, so every status appears in the demo.
    const ageDays = i >= count - 4 ? count - 1 - i : Math.floor(random() * 90);
    const createdAt = new Date(now - ageDays * DAY - Math.floor(random() * DAY)).toISOString();
    const forSale = products.filter((p) => p.createdAt < createdAt);
    const lineCount = 1 + Math.floor(random() * 3);
    const chosen = new Map<string, DemoProduct>();
    while (chosen.size < lineCount) {
      const p = pick(forSale);
      chosen.set(p.id, p);
    }
    const lines = [...chosen.values()].map((p): DemoOrderLine => ({
      productId: p.id,
      sku: p.variants[0].sku,
      title: p.title,
      image: p.images[0] ?? null,
      options: p.variants[0].options,
      category: p.category,
      listingType: p.listingType,
      storeId: p.storeId,
      quantity: p.listingType === 'asset' && random() > 0.8 ? 2 : 1,
      unitPriceUsd: p.priceUsd,
    }));
    return {
      id: demoId('order', i),
      number: 1000 + i,
      buyerId: buyer.id,
      buyerEmail: buyer.email,
      buyerName: buyer.name,
      brief: lines.some((l) => l.listingType === 'commission') ? BRIEFS[i % 3] : null,
      createdAt,
      status: (ageDays > 10 ? 'delivered' : ageDays > 3 ? 'shipped' : 'paid') as DemoOrderStatus,
      lines,
    };
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
