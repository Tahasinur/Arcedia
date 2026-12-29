import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Currency } from '@arcedia/contracts';
import { CatalogClient, type QuoteLine } from '../clients/catalog.client.js';
import { priceLines } from '../checkout/pricing.js';
import { DB, type Database } from '../db/database.module.js';
import { cartItems, carts } from '../db/schema.js';

export interface CartOwner {
  userId?: string;
  guestCartId?: string;
}

const MAX_QUANTITY = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const OWN_LISTING = 'You cannot buy your own listing';

const whyNot = (line?: QuoteLine) =>
  line?.reason === 'one_per_order'
    ? 'A commission can be ordered once per checkout'
    : `Only ${line?.stock ?? 0} available`;

@Injectable()
export class CartService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly catalog: CatalogClient,
  ) {}

  /**
   * Resolves the cart for this request. When a guest signs in, the items of the anonymous
   * cart are merged into the account cart and the guest cart is removed.
   */
  async resolve({ userId, guestCartId }: CartOwner): Promise<string> {
    if (guestCartId && !UUID_RE.test(guestCartId)) {
      throw new BadRequestException('Invalid cart id');
    }
    if (!userId) {
      if (!guestCartId) throw new BadRequestException('Missing cart id');
      await this.db.insert(carts).values({ id: guestCartId }).onConflictDoNothing();
      return guestCartId;
    }
    let [cart] = await this.db.select().from(carts).where(eq(carts.userId, userId));
    if (!cart) {
      [cart] = await this.db
        .insert(carts)
        .values({ id: randomUUID(), userId })
        .onConflictDoNothing()
        .returning();
      cart ??= (await this.db.select().from(carts).where(eq(carts.userId, userId)))[0];
    }
    if (guestCartId && guestCartId !== cart.id) await this.merge(guestCartId, cart.id);
    return cart.id;
  }

  private async merge(fromCartId: string, toCartId: string) {
    const [guest] = await this.db.select().from(carts).where(eq(carts.id, fromCartId));
    if (!guest || guest.userId) return;
    await this.db.transaction(async (tx) => {
      const items = await tx.select().from(cartItems).where(eq(cartItems.cartId, fromCartId));
      for (const item of items) {
        await tx
          .insert(cartItems)
          .values({ ...item, cartId: toCartId })
          .onConflictDoUpdate({
            target: [cartItems.cartId, cartItems.sku],
            set: {
              quantity: sql`LEAST(${cartItems.quantity} + ${item.quantity}, ${MAX_QUANTITY})`,
            },
          });
      }
      await tx.delete(carts).where(eq(carts.id, fromCartId));
    });
  }

  async items(cartId: string) {
    return this.db
      .select()
      .from(cartItems)
      .where(eq(cartItems.cartId, cartId))
      .orderBy(cartItems.addedAt);
  }

  async view(cartId: string, currency: Currency) {
    const items = await this.items(cartId);
    if (items.length === 0)
      return {
        currency,
        stores: [],
        unavailable: [],
        needsBrief: false,
        subtotal: 0,
        tax: 0,
        count: 0,
      };
    const [quote, rate] = await Promise.all([this.catalog.quote(items), this.catalog.usdToBdt()]);
    const priced = priceLines(quote, currency, rate);
    const byKey = new Map(items.map((i) => [`${i.productId}:${i.sku}`, i]));
    return {
      currency,
      ...priced,
      stores: priced.stores.map((s) => ({
        ...s,
        lines: s.lines.map((l) => {
          const ci = byKey.get(`${l.productId}:${l.sku}`);
          return {
            ...l,
            brief: ci?.brief ?? null,
            referenceUrls: ci?.referenceUrls ?? [],
          };
        }),
      })),
    };
  }

  async add(
    cartId: string,
    productId: string,
    sku: string,
    quantity: number,
    ownStoreId?: string | null,
    brief?: string,
    referenceUrls?: string[],
  ) {
    const [existing] = await this.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.sku, sku)));
    const wanted = Math.min(MAX_QUANTITY, (existing?.quantity ?? 0) + quantity);
    const [line] = await this.catalog.quote([{ productId, sku, quantity: wanted }]);
    if (!line?.title) throw new BadRequestException('This listing is not available');
    if (!line.available) throw new BadRequestException(whyNot(line));
    if (ownStoreId && line.storeId === ownStoreId) throw new BadRequestException(OWN_LISTING);
    // Atomic increment prevents lost updates under concurrent add-to-cart clicks, bounded by
    // live available stock and MAX_QUANTITY (and 1 for commissions).
    const cap =
      line.listingType === 'commission'
        ? 1
        : Math.min(MAX_QUANTITY, Math.max(1, line.stock ?? MAX_QUANTITY));
    const trimmedBrief = brief?.trim() || null;
    const refs = referenceUrls?.slice(0, 8) ?? [];
    await this.db
      .insert(cartItems)
      .values({
        cartId,
        productId,
        sku,
        quantity: Math.min(quantity, cap),
        brief: trimmedBrief,
        referenceUrls: refs,
      })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.sku],
        set: {
          quantity: sql`LEAST(${cartItems.quantity} + ${quantity}, ${cap})`,
          ...(trimmedBrief !== null && { brief: trimmedBrief }),
          ...(referenceUrls !== undefined && { referenceUrls: refs }),
        },
      });
    await this.touch(cartId);
  }

  async setLineBrief(cartId: string, sku: string, brief?: string, referenceUrls?: string[]) {
    const [item] = await this.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.sku, sku)));
    if (!item) throw new BadRequestException('Item not in cart');
    await this.db
      .update(cartItems)
      .set({
        ...(brief !== undefined && { brief: brief.trim() || null }),
        ...(referenceUrls !== undefined && { referenceUrls: referenceUrls.slice(0, 8) }),
      })
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.sku, sku)));
    await this.touch(cartId);
  }

  async setQuantity(cartId: string, sku: string, quantity: number) {
    if (quantity <= 0) return this.remove(cartId, sku);
    const [item] = await this.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.sku, sku)));
    if (!item) throw new BadRequestException('Item not in cart');
    const [line] = await this.catalog.quote([{ productId: item.productId, sku, quantity }]);
    if (!line?.available) throw new BadRequestException(whyNot(line));
    await this.db
      .update(cartItems)
      .set({ quantity: Math.min(quantity, MAX_QUANTITY) })
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.sku, sku)));
    await this.touch(cartId);
  }

  async remove(cartId: string, sku: string) {
    await this.db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.sku, sku)));
    await this.touch(cartId);
  }

  async clear(cartId: string) {
    await this.db.delete(cartItems).where(eq(cartItems.cartId, cartId));
  }

  async count(cartId: string) {
    const [row] = await this.db
      .select({ n: sql<number>`coalesce(sum(${cartItems.quantity}), 0)::int` })
      .from(cartItems)
      .where(eq(cartItems.cartId, cartId));
    return row.n;
  }

  private touch(cartId: string) {
    return this.db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId));
  }
}
