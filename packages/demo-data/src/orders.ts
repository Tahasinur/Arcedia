import type { ListingType, TradeState } from '@arcedia/contracts';
import { demoId } from './ids.js';
import { BUYERS } from './people.js';
import { demoProducts, type DemoProduct } from './products.js';
import { prng } from './random.js';

export type DemoOrderStatus = 'paid' | 'completed' | 'partially_refunded' | 'refunded';

export interface DemoOrderLine {
  /** Each line is its own seller order, trade and held payment. */
  sellerOrderId: string;
  tradeId: string;
  tradeReference: string;
  state: TradeState;
  deliveryDays: number | null;
  revisions: number | null;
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

function demoState(type: ListingType, ageDays: number): TradeState {
  if (type === 'asset') return ageDays <= 2 ? 'reviewing' : 'completed';
  return ageDays <= 10 ? 'in_progress' : ageDays <= 14 ? 'reviewing' : 'completed';
}

function orderStatus(lines: DemoOrderLine[]): DemoOrderStatus {
  const refunded = lines.filter((l) => l.state === 'refunded').length;
  if (refunded === lines.length) return 'refunded';
  if (refunded) return 'partially_refunded';
  return lines.every((l) => l.state === 'completed') ? 'completed' : 'paid';
}

/**
 * 80 past orders over the 90 days before a fixed date, so dashboards, sales charts, reviews
 * ("verified purchase") and payouts have history.
 */
export function demoOrders(count = 80, now = Date.UTC(2026, 11, 20)): DemoOrder[] {
  const random = prng(2026);
  const products = demoProducts();
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const orders = Array.from({ length: count }, (_, i): DemoOrder => {
    const buyer = BUYERS[i % BUYERS.length];
    // The last few orders are recent, so every status appears in the demo.
    const ageDays = i >= count - 4 ? count - 1 - i : Math.floor(random() * 90);
    const createdAt = new Date(now - ageDays * DAY - Math.floor(random() * DAY)).toISOString();
    const forSale = products.filter((p) => p.createdAt < createdAt);
    const pool = forSale.length > 0 ? forSale : products;
    const lineCount = Math.min(pool.length, 1 + Math.floor(random() * 3));
    const chosen = new Map<string, DemoProduct>();
    while (chosen.size < lineCount) {
      const p = pick(pool);
      chosen.set(p.id, p);
    }
    const lines = [...chosen.values()].map((p, k): DemoOrderLine => ({
      sellerOrderId: demoId('seller-order', `${i}-${k}`),
      tradeId: demoId('trade', `${i}-${k}`),
      tradeReference: `AR${1000 + i}00000${k}`,
      state: demoState(p.listingType, ageDays),
      deliveryDays: p.details.deliveryDays,
      revisions: p.details.revisions,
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
      status: 'paid',
      lines,
    };
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // One commission whose creator missed the deadline, and two recent problems.
  const lines = orders.flatMap((o) => o.lines);
  const missed = lines.find((l) => l.listingType === 'commission' && l.state === 'completed');
  if (missed) missed.state = 'refunded';
  const finished = orders.filter((o) => o.lines[0].state === 'completed').slice(-2);
  for (const o of finished) o.lines[0].state = 'disputed';
  for (const o of orders) o.status = orderStatus(o.lines);
  return orders;
}
