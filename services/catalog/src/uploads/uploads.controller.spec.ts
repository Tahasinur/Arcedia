import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@arcedia/service-kit';
import type { CatalogConfig } from '../config.js';
import { ProductQueryDto } from '../products/dto/query.dto.js';
import { UploadsController } from './uploads.controller.js';

const seller: AuthUser = {
  sub: 'u1',
  email: 'seller@arcedia.dev',
  name: 'Seller',
  roles: ['seller'],
  storeId: 'store-1',
};

function makeController(cloudinaryUrl: string | undefined, store: { suspended?: boolean } | null) {
  const stores = {
    findById: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(store) }),
  };
  return new UploadsController({ cloudinaryUrl } as CatalogConfig, stores as never);
}

describe('UploadsController.sign & ProductQueryDto bounds', () => {
  it('rejects sellers without a store or with a suspended store (SEC-12)', async () => {
    const ctrl = makeController('cloudinary://12345:secret@cloud', { suspended: false });
    await expect(ctrl.sign({ ...seller, storeId: null })).rejects.toThrow(ForbiddenException);

    const suspendedCtrl = makeController('cloudinary://12345:secret@cloud', { suspended: true });
    await expect(suspendedCtrl.sign(seller)).rejects.toThrow(ForbiddenException);
  });

  it('returns 503 when Cloudinary is not configured and signed params when configured (TEST-02)', async () => {
    const unconfigured = makeController(undefined, { suspended: false });
    await expect(unconfigured.sign(seller)).rejects.toThrow(ServiceUnavailableException);

    const configured = makeController('cloudinary://12345:mysecret@mycloud', { suspended: false });
    const res = await configured.sign(seller);
    expect(res.url).toBe('https://api.cloudinary.com/v1_1/mycloud/image/upload');
    expect(res.apiKey).toBe('12345');
    expect(res.folder).toBe('arcedia/stores/store-1');
    expect(res.allowed_formats).toBe('jpg,png,webp,gif');
    expect(res.signature).toMatch(/^[a-f0-9]{40}$/);
  });

  it('rejects Infinity, NaN, and oversized prices in ProductQueryDto (BUG-01)', async () => {
    const infDto = plainToInstance(ProductQueryDto, { minPrice: 'Infinity', maxPrice: '1e308' });
    const errors = await validate(infDto);
    const props = errors.map((e) => e.property);
    expect(props).toContain('minPrice');
    expect(props).toContain('maxPrice');

    const validDto = plainToInstance(ProductQueryDto, { minPrice: '10', maxPrice: '250' });
    expect(await validate(validDto)).toHaveLength(0);
  });
});
