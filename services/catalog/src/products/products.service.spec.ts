import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';

describe('ProductsService.suggest', () => {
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
});
