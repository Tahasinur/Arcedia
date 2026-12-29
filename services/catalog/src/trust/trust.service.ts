import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { EventBus, type AuthUser } from '@arcedia/service-kit';
import { Product } from '../products/product.schema.js';
import { BlockedFileHash, DmcaClaim, ModerationReport, type ReportReason } from './trust.schema.js';

/**
 * Phase 5 Trust & Safety service: Report Listing/User moderation queue, DMCA Copyright
 * Takedown Portal, automated strike publication (for Identity 3-strike auto-suspension), and
 * infringing file SHA-256 deduplication.
 */
@Injectable()
export class TrustSafetyService {
  constructor(
    @InjectModel(ModerationReport.name) private readonly reports: Model<ModerationReport>,
    @InjectModel(DmcaClaim.name) private readonly dmca: Model<DmcaClaim>,
    @InjectModel(BlockedFileHash.name) private readonly hashes: Model<BlockedFileHash>,
    @InjectModel(Product.name) private readonly products: Model<Product>,
    private readonly bus: EventBus,
  ) {}

  async submitReport(
    user: AuthUser,
    input: {
      targetType: 'product' | 'user';
      targetId: string;
      reason: ReportReason;
      details: string;
    },
  ) {
    if (input.targetType === 'product') {
      const exists = await this.products.exists({ _id: input.targetId });
      if (!exists) throw new NotFoundException('Listing not found');
    }
    const created = await this.reports.create({
      targetType: input.targetType,
      targetId: input.targetId,
      reporterId: user.sub,
      reason: input.reason,
      details: input.details.trim(),
    });
    return created.toObject();
  }

  listReports(status?: 'open' | 'dismissed' | 'actioned') {
    const filter = status ? { status } : {};
    return this.reports.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  }

  async resolveReport(reportId: string, action: 'dismiss' | 'takedown', note?: string) {
    const nextStatus = action === 'takedown' ? 'actioned' : 'dismissed';
    const report = await this.reports.findOneAndUpdate(
      { _id: reportId, status: 'open' },
      { $set: { status: nextStatus, resolutionNote: note?.trim() || null } },
      { new: true },
    );
    if (!report) {
      const exists = await this.reports.exists({ _id: reportId });
      if (!exists) throw new NotFoundException('Report not found');
      throw new BadRequestException('Report already closed');
    }

    if (action === 'takedown' && report.targetType === 'product') {
      const product = await this.products.findByIdAndUpdate(
        report.targetId,
        { status: 'blocked' },
        { new: true },
      );
      if (product) {
        await this.bus.publish('product.unpublished', {
          productId: product._id,
          storeId: product.storeId,
        });
      }
    }
    return report.toObject();
  }

  async submitDmca(
    user: AuthUser | undefined,
    input: {
      productId: string;
      claimantName: string;
      claimantEmail: string;
      originalWorkUrl: string;
      statement: string;
      signature: string;
      fileSha256?: string;
    },
  ) {
    const product = await this.products
      .findOne({ $or: [{ _id: input.productId }, { slug: input.productId }] })
      .lean();
    if (!product) throw new NotFoundException('Listing not found');
    const cleanHash = input.fileSha256?.trim().toLowerCase() || null;
    const claim = await this.dmca.create({
      productId: product._id,
      storeId: product.storeId,
      productTitle: product.title,
      reporterId: user?.sub ?? null,
      claimantName: input.claimantName.trim(),
      claimantEmail: input.claimantEmail.trim().toLowerCase(),
      originalWorkUrl: input.originalWorkUrl.trim(),
      statement: input.statement.trim(),
      signature: input.signature.trim(),
      fileSha256: cleanHash,
    });
    return claim.toObject();
  }

  listDmca(status?: 'open' | 'takedown_enforced' | 'dismissed') {
    const filter = status ? { status } : {};
    return this.dmca.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  }

  /**
   * Executes a DMCA takedown: blocks the listing, records any infringing file SHA-256 hash to
   * block re-uploads, and emits `dmca.strike_issued` so Identity enforces the 3-strike policy.
   */
  async enforceDmca(claimId: string, action: 'enforce' | 'dismiss') {
    const nextStatus = action === 'enforce' ? 'takedown_enforced' : 'dismissed';
    // Atomic claim-transition prevents concurrent clicks from emitting duplicate strikes.
    const claim = await this.dmca.findOneAndUpdate(
      { _id: claimId, status: 'open' },
      { $set: { status: nextStatus, resolvedAt: new Date() } },
      { new: true },
    );
    if (!claim) {
      const exists = await this.dmca.exists({ _id: claimId });
      if (!exists) throw new NotFoundException('DMCA claim not found');
      throw new BadRequestException('DMCA claim already closed');
    }

    if (action === 'enforce') {
      await this.products.updateOne({ _id: claim.productId }, { $set: { status: 'blocked' } });
      if (claim.fileSha256) {
        await this.hashes.updateOne(
          { sha256: claim.fileSha256 },
          {
            $setOnInsert: {
              sha256: claim.fileSha256,
              claimId: claim._id,
              reason: `DMCA takedown: ${claim.productTitle}`,
            },
          },
          { upsert: true },
        );
      }
      await this.bus.publish('product.unpublished', {
        productId: claim.productId,
        storeId: claim.storeId,
      });
      await this.bus.publish('dmca.strike_issued', {
        claimId: claim._id,
        productId: claim.productId,
        storeId: claim.storeId,
        reason: `DMCA takedown by ${claim.claimantName}`,
      });
    }
    return claim.toObject();
  }

  async isHashBlocked(sha256: string) {
    const clean = sha256.trim().toLowerCase();
    const hit = await this.hashes.findOne({ sha256: clean }).lean();
    return { blocked: Boolean(hit), claimId: hit?.claimId ?? null, reason: hit?.reason ?? null };
  }
}
