import { describe, expect, it, vi } from 'vitest';
import { TrustSafetyService } from './trust.service.js';

describe('TrustSafetyService (Phase 5 DMCA & Reports)', () => {
  it('enforces DMCA takedown by blocking the listing, recording SHA-256 hash, and publishing a strike', async () => {
    const claim = {
      _id: 'claim-1',
      productId: 'prod-1',
      storeId: 'store-1',
      productTitle: 'Copied Sprites',
      claimantName: 'Original Artist',
      fileSha256: 'a'.repeat(64),
      status: 'takedown_enforced',
      resolvedAt: new Date(),
      toObject() {
        return { _id: this._id, status: this.status };
      },
    };
    const dmca = {
      findOneAndUpdate: vi.fn().mockResolvedValueOnce(claim).mockResolvedValueOnce(null),
      exists: vi.fn().mockResolvedValue(true),
    };
    const products = { updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }) };
    const hashes = { updateOne: vi.fn().mockResolvedValue({ upsertedCount: 1 }) };
    const bus = { publish: vi.fn().mockResolvedValue(undefined) };

    const svc = new TrustSafetyService(
      {} as never,
      dmca as never,
      hashes as never,
      products as never,
      bus as never,
    );

    const res = await svc.enforceDmca('claim-1', 'enforce');
    expect(res.status).toBe('takedown_enforced');
    expect(products.updateOne).toHaveBeenCalledWith(
      { _id: 'prod-1' },
      { $set: { status: 'blocked' } },
    );
    expect(hashes.updateOne).toHaveBeenCalledWith({ sha256: 'a'.repeat(64) }, expect.any(Object), {
      upsert: true,
    });
    expect(bus.publish).toHaveBeenCalledWith('product.unpublished', {
      productId: 'prod-1',
      storeId: 'store-1',
    });
    expect(bus.publish).toHaveBeenCalledWith('dmca.strike_issued', {
      claimId: 'claim-1',
      productId: 'prod-1',
      storeId: 'store-1',
      reason: 'DMCA takedown by Original Artist',
    });
  });
});
