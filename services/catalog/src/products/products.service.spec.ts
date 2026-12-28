import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { LIVE } from './product.schema.js';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  it('falls back from Atlas Search once and rethrows instead of recursing infinitely', async () => {
    const aggregate = vi.fn().mockRejectedValue(new Error('mongo down'));
    const svc = new ProductsService(
      { aggregate } as never,
      {} as never,
      { useAtlasSearch: true } as never,
      {} as never,
      {} as never,
    );
    (svc as unknown as { atlasSearch: boolean }).atlasSearch = true;

    await expect(svc.suggest('tileset')).rejects.toThrow('mongo down');
    expect(aggregate).toHaveBeenCalledTimes(2);
    expect((svc as unknown as { atlasSearch: boolean }).atlasSearch).toBe(false);
  });

  it('filters related() by LIVE visibility so draft slugs return 404 (SEC-12)', async () => {
    const lean = vi.fn().mockResolvedValue(null);
    const findOne = vi.fn().mockReturnValue({ lean });
    const svc = new ProductsService(
      { findOne } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(svc.related('secret-draft', 'USD')).rejects.toThrow(NotFoundException);
    expect(findOne).toHaveBeenCalledWith({ slug: 'secret-draft', ...LIVE });
  });

  it('blocks suspended stores from editing their products (SEC-12)', async () => {
    const product = { _id: 'p1', storeId: 's1', status: 'active', storeSuspended: true };
    const svc = new ProductsService(
      { findById: vi.fn().mockResolvedValue(product) } as never,
      {
        findById: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue({ suspended: true }) }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      svc.update(
        'p1',
        { title: 'Updated' } as never,
        {
          sub: 'u1',
          roles: ['seller'],
          storeId: 's1',
        } as never,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects compareAt <= price, priceUsd < 1, and updates ratings atomically via pipeline (FUN-09, FUN-10)', async () => {
    const updateOne = vi.fn().mockResolvedValue({ modifiedCount: 1 });
    const svc = new ProductsService(
      { updateOne, exists: vi.fn().mockResolvedValue(false) } as never,
      {
        findById: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue({ _id: 's1', name: 'S', slug: 's' }),
        }),
      } as never,
      {} as never,
      {
        toUsd: (amount: number, cur: string) => (cur === 'USD' ? amount : Math.round(amount / 250)),
      } as never,
      {} as never,
    );

    await expect(
      svc.create(
        {
          title: 'Pack',
          description: 'Desc',
          listingType: 'asset',
          category: 'art-2d',
          details: {
            license: 'personal',
            engines: ['any'],
            formats: ['PNG'],
            aiUse: 'none',
            game: null,
            deliveryDays: null,
            revisions: null,
          },
          images: ['https://example.com/a.png'],
          price: { amount: 1000, currency: 'USD' },
          compareAt: { amount: 900, currency: 'USD' },
          variants: [{ sku: 'OK-1', options: {}, stock: 5 }],
        } as never,
        { sub: 'u1', roles: ['seller'], storeId: 's1' } as never,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.create(
        {
          title: 'Tiny',
          description: 'Desc',
          listingType: 'asset',
          category: 'art-2d',
          details: {
            license: 'personal',
            engines: ['any'],
            formats: ['PNG'],
            aiUse: 'none',
            game: null,
            deliveryDays: null,
            revisions: null,
          },
          images: ['https://example.com/a.png'],
          price: { amount: 100, currency: 'BDT' },
          variants: [{ sku: 'OK-2', options: {}, stock: 5 }],
        } as never,
        { sub: 'u1', roles: ['seller'], storeId: 's1' } as never,
      ),
    ).rejects.toThrow(BadRequestException);

    await svc.applyRating('p1', 5);
    expect(updateOne).toHaveBeenCalledTimes(1);
    expect(Array.isArray(updateOne.mock.calls[0][1])).toBe(true);
  });
});
