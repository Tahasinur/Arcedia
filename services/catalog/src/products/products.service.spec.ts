import { ForbiddenException, NotFoundException } from '@nestjs/common';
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
});
