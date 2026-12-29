import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { BUYERS, demoProducts, demoReviews, STORES } from '@arcedia/demo-data';
import { CONFIG, type CatalogConfig } from '../config.js';
import { Product } from '../products/product.schema.js';
import { StoreView } from '../stores/store.schema.js';
import { DmcaClaim, ModerationReport } from '../trust/trust.schema.js';

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: number; writeErrors?: Array<{ code?: number }> };
  if (err.code === 11000) return true;
  return Array.isArray(err.writeErrors) && err.writeErrors.length > 0
    ? err.writeErrors.every((e) => e.code === 11000)
    : false;
}

/** Fills an empty catalog with the demo listings (see packages/demo-data). */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectModel(Product.name) private readonly products: Model<Product>,
    @InjectModel(StoreView.name) private readonly stores: Model<StoreView>,
    @InjectModel(ModerationReport.name) private readonly reports: Model<ModerationReport>,
    @InjectModel(DmcaClaim.name) private readonly dmcaClaims: Model<DmcaClaim>,
    @Inject(CONFIG) private readonly config: CatalogConfig,
  ) {}

  async onApplicationBootstrap() {
    if (this.config.seed) await this.seed();
  }

  async seed() {
    if ((await this.stores.estimatedDocumentCount()) === 0) {
      try {
        await this.stores.insertMany(
          STORES.map((s) => ({
            _id: s.id,
            name: s.name,
            slug: s.slug,
            city: s.city,
            accentColor: s.accent,
          })),
          { ordered: false },
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
    if ((await this.products.estimatedDocumentCount()) === 0) {
      const ratings = new Map<string, { sum: number; count: number }>();
      for (const r of demoReviews()) {
        const current = ratings.get(r.productId) ?? { sum: 0, count: 0 };
        ratings.set(r.productId, { sum: current.sum + r.rating, count: current.count + 1 });
      }
      const storeById = new Map(STORES.map((s) => [s.id, s]));
      const allDemo = demoProducts();
      const assetsByStore = new Map<string, string[]>();
      for (const p of allDemo) {
        if (p.listingType !== 'asset') continue;
        const arr = assetsByStore.get(p.storeId) ?? [];
        arr.push(p.id);
        assetsByStore.set(p.storeId, arr);
      }

      let freeAssigned = 0;
      let pwywAssigned = 0;
      let bundleAssigned = 0;
      const docs = allDemo.map((p, idx) => {
        const rating = ratings.get(p.id);
        const store = storeById.get(p.storeId)!;
        const previews: { audioUrl?: string; model3dUrl?: string } = {};
        if (p.category === 'audio') previews.audioUrl = '/demo/preview-chiptune.wav';
        if (p.category === 'models-3d')
          previews.model3dUrl = `https://arcedia.dev/models/${p.slug}.glb`;

        let pricingMode: 'fixed' | 'free' | 'pwyw' = 'fixed';
        let priceUsd = p.priceUsd;
        let compareAtUsd = p.compareAtUsd;
        let bundleProductIds: string[] = [];

        if (p.listingType === 'asset' && idx >= 12) {
          if (freeAssigned < 2 && !p.compareAtUsd) {
            pricingMode = 'free';
            priceUsd = 0;
            compareAtUsd = null;
            freeAssigned++;
          } else if (pwywAssigned < 2 && !p.compareAtUsd) {
            pricingMode = 'pwyw';
            pwywAssigned++;
          } else if (bundleAssigned < 3) {
            const siblings = (assetsByStore.get(p.storeId) ?? []).filter((id) => id !== p.id);
            if (siblings.length >= 2) {
              bundleProductIds = siblings.slice(0, 2);
              bundleAssigned++;
            }
          }
        }

        const isCommission = p.listingType === 'commission';
        const hasVersionHistory = !isCommission && idx % 3 === 0;
        const createdAt = new Date(p.createdAt);
        return {
          _id: p.id,
          storeId: p.storeId,
          storeName: store.name,
          storeSlug: store.slug,
          slug: p.slug,
          title: p.title,
          description: p.description,
          listingType: p.listingType,
          details: p.details,
          category: p.category,
          subcategory: p.subcategory,
          tags: p.tags,
          images: p.images,
          previews,
          assetVersion: hasVersionHistory ? '1.2.0' : '1.0.0',
          versionHistory: hasVersionHistory
            ? [
                {
                  version: '1.0.0',
                  changelog: 'Initial release with full engine-ready package and license.',
                  releasedAt: createdAt,
                },
                {
                  version: '1.2.0',
                  changelog: 'Added Godot 4.3 + Unity 6 presets, normal maps, and bug fixes.',
                  releasedAt: new Date(createdAt.getTime() + 14 * 86_400_000),
                },
              ]
            : [],
          addons: isCommission
            ? [
                { name: 'Editable Source Files (.ase / .blend)', priceUsd: 1500 },
                { name: 'Express 48h Turnaround', priceUsd: 2500 },
              ]
            : [],
          extraRevisionPriceUsd: isCommission ? 800 : null,
          requireAcceptance: isCommission && idx % 2 === 0,
          pricingMode,
          bundleProductIds,
          priceUsd,
          compareAtUsd,
          options: p.options,
          variants: p.variants,
          totalStock: p.variants.reduce((n, v) => n + v.stock, 0),
          status: 'active',
          ratingAvg: rating ? Math.round((rating.sum / rating.count) * 100) / 100 : 0,
          ratingCount: rating?.count ?? 0,
          salesCount: p.salesCount,
          createdAt,
        };
      });
      try {
        await this.products.insertMany(docs, { ordered: false });
        this.logger.log(`demo catalog loaded: ${docs.length} listings`);
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }

    // Seed Trust & Safety demo items so /admin?tab=dmca has live cases to triage.
    const sampleProducts = demoProducts();
    if ((await this.reports.estimatedDocumentCount()) === 0 && sampleProducts.length >= 2) {
      try {
        await this.reports.insertMany(
          [
            {
              targetType: 'product',
              targetId: sampleProducts[4].id,
              reporterId: BUYERS[1].id,
              reason: 'misleading',
              details:
                'Preview screenshot shows animated torches, please clarify if included in base pack.',
              status: 'open',
            },
            {
              targetType: 'product',
              targetId: sampleProducts[6].id,
              reporterId: BUYERS[2].id,
              reason: 'copyright',
              details:
                'Checked attribution against original CC0 shader library; verified original work.',
              status: 'dismissed',
              resolutionNote: 'Creator provided original project source files and timestamps.',
            },
          ],
          { ordered: false },
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
    if ((await this.dmcaClaims.estimatedDocumentCount()) === 0 && sampleProducts.length >= 8) {
      try {
        await this.dmcaClaims.insertMany(
          [
            {
              productId: sampleProducts[7].id,
              storeId: sampleProducts[7].storeId,
              productTitle: sampleProducts[7].title,
              reporterId: BUYERS[1].id,
              claimantName: 'Studio Nova Rights Team',
              claimantEmail: 'legal@studionova.example',
              originalWorkUrl: 'https://studionova.example/catalog/retro-sprite-set',
              statement:
                'Sample demo copyright claim submitted for admin review workflow demonstration.',
              signature: 'A. Rahman, Legal Representative',
              status: 'open',
            },
            {
              productId: sampleProducts[5].id,
              storeId: sampleProducts[5].storeId,
              productTitle: sampleProducts[5].title,
              reporterId: null,
              claimantName: 'Indie Audio Guild',
              claimantEmail: 'rights@indieaudio.example',
              originalWorkUrl: 'https://indieaudio.example/loops/chiptune-04',
              statement: 'Closed demo review — confirmed licensed original composition.',
              signature: 'M. Silva',
              status: 'dismissed',
              resolvedAt: new Date(Date.now() - 5 * 86_400_000),
            },
          ],
          { ordered: false },
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
  }
}
