import { describe, expect, it, vi } from 'vitest';
import { ChatService } from '../chat/chat.service.js';
import { WishlistController } from '../wishlist/wishlist.controller.js';
import { ReviewsService } from './reviews.service.js';

describe('Engagement Sprint 3 regressions (FUN-03, FUN-04, FUN-05, FUN-13)', () => {
  it('ReviewsService falls back to recent sort on unknown sort and handles trailing spaces in user.name', async () => {
    const aggregate = vi.fn().mockResolvedValue([]);
    const create = vi.fn(async (doc: Record<string, unknown>) => ({
      ...doc,
      _id: 'r1',
      toObject: () => doc,
    }));
    const svc = new ReviewsService(
      { aggregate, create } as never,
      { exists: vi.fn().mockResolvedValue(false) } as never,
      {
        products: vi.fn().mockResolvedValue([{ id: 'p1', store: { id: 's1' } }]),
        hasPurchased: vi.fn().mockResolvedValue(true),
      } as never,
      { publish: vi.fn().mockResolvedValue(undefined) } as never,
    );

    await svc.forProduct('p1', 'invalid' as never, 1);
    const sortStage = aggregate.mock.calls[0][0].find((s: Record<string, unknown>) => '$sort' in s);
    expect(sortStage.$sort).toEqual({ createdAt: -1 });

    const created = (await svc.create({ sub: 'u1', name: 'Maya   ', roles: ['buyer'] } as never, {
      productId: 'p1',
      rating: 5,
      comment: 'Great pack!',
    })) as { authorName: string };
    expect(created.authorName).toBe('Maya');

    await expect(
      svc.create(
        { sub: 'u2', name: 'Unverified', roles: ['buyer'], emailVerified: false } as never,
        { productId: 'p1', rating: 5, comment: 'Should be blocked' },
      ),
    ).rejects.toThrow(/Verify your email/);
  });

  it('ChatService.history fetches latest 100 descending, reverses chronologically, and zeroes unread', async () => {
    const leanMessages = vi.fn().mockResolvedValue([
      { _id: 'm102', text: 'newest', createdAt: new Date('2026-01-02T00:02:00Z') },
      { _id: 'm101', text: 'older', createdAt: new Date('2026-01-02T00:01:00Z') },
    ]);
    const limit = vi.fn().mockReturnValue({ lean: leanMessages });
    const sort = vi.fn().mockReturnValue({ limit });
    const find = vi.fn().mockReturnValue({ sort });
    const convDoc = {
      _id: 'c1',
      buyerId: 'b1',
      storeId: 's1',
      unreadBuyer: 7,
      unreadSeller: 2,
      toObject: () => ({
        _id: 'c1',
        buyerId: 'b1',
        storeId: 's1',
        unreadBuyer: 7,
        unreadSeller: 2,
      }),
    };
    const updateOne = vi.fn().mockResolvedValue({ modifiedCount: 1 });
    const chat = new ChatService(
      { findById: vi.fn().mockResolvedValue(convDoc), updateOne } as never,
      { find } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const res = await chat.history('c1', { sub: 'b1', roles: ['buyer'] } as never);
    expect(sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(limit).toHaveBeenCalledWith(100);
    expect(res.messages.map((m: { text: string }) => m.text)).toEqual(['older', 'newest']);
    expect(res.conversation.unreadBuyer).toBe(0);
    expect(res.conversation.unreadSeller).toBe(2);
  });

  it('WishlistController.list chunks >100 product IDs into batches of <=100 for catalog by-ids', async () => {
    const saved = Array.from({ length: 125 }, (_, i) => ({
      productId: `p-${i}`,
      createdAt: new Date(),
      priceUsdAtAdd: 2000,
    }));
    const itemsModel = {
      find: vi.fn().mockReturnValue({
        sort: vi.fn().mockReturnValue({
          skip: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(saved) }),
          }),
        }),
      }),
    };
    const productsFn = vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, title: id, price: 1500 })),
    );
    const ctrl = new WishlistController(itemsModel as never, { products: productsFn } as never);
    const out = await ctrl.list({ sub: 'u1', roles: ['buyer'] } as never, 'USD');
    expect(productsFn).toHaveBeenCalledTimes(2);
    expect(productsFn.mock.calls[0][0]).toHaveLength(100);
    expect(productsFn.mock.calls[1][0]).toHaveLength(25);
    expect(out).toHaveLength(125);
    expect(out.every((row) => row.product !== null)).toBe(true);
  });
});
