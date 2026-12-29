import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import type { HydratedDocument } from 'mongoose';
import {
  AI_USES,
  LICENSES,
  LISTING_TYPES,
  PRICING_MODES,
  type AiUse,
  type Engine,
  type License,
  type ListingDetails,
  type ListingType,
  type PricingMode,
} from '@arcedia/contracts';

export const PRODUCT_STATUSES = ['draft', 'active', 'archived', 'blocked'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

@Schema({ _id: false })
export class Variant {
  @Prop({ required: true })
  sku: string;

  /** e.g. { size: 'M' }; empty for products without options. */
  @Prop({ type: Object, default: {} })
  options: Record<string, string>;

  @Prop({ required: true, min: 0 })
  stock: number;
}

@Schema({ _id: false })
export class ProductOption {
  @Prop({ required: true })
  name: string;

  @Prop({ type: [String], default: [] })
  values: string[];
}

@Schema({ _id: false })
export class Details implements ListingDetails {
  @Prop({ type: String, enum: LICENSES, required: true })
  license: License;

  @Prop({ type: [String], default: ['any'] })
  engines: Engine[];

  @Prop({ type: [String], default: [] })
  formats: string[];

  @Prop({ type: String, enum: AI_USES, required: true })
  aiUse: AiUse;

  @Prop({ type: String, default: null })
  game: string | null;

  @Prop({ type: Number, default: null })
  deliveryDays: number | null;

  @Prop({ type: Number, default: null })
  revisions: number | null;
}

@Schema({ _id: false })
export class ProductPreviews {
  @Prop({ type: String, default: null })
  audioUrl?: string | null;

  @Prop({ type: String, default: null })
  model3dUrl?: string | null;

  @Prop({ type: String, default: null })
  videoUrl?: string | null;
}

@Schema({ _id: false })
export class VersionEntry {
  @Prop({ required: true })
  version: string;

  @Prop({ required: true })
  changelog: string;

  @Prop({ type: Date, default: () => new Date() })
  releasedAt: Date;
}

@Schema({ _id: false })
export class CommissionAddon {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, min: 100 })
  priceUsd: number;
}

/**
 * Prices are stored once, in USD cents, and converted to the shopper's
 * currency at read time with the current rate.
 */
@Schema({ collection: 'products', timestamps: true })
export class Product {
  @Prop({ type: String, default: () => randomUUID() })
  _id: string;

  @Prop({ required: true, index: true })
  storeId: string;

  @Prop({ required: true })
  storeName: string;

  @Prop({ required: true })
  storeSlug: string;

  @Prop({ required: true, unique: true })
  slug: string;

  @Prop({ required: true })
  title: string;

  @Prop({ default: '' })
  description: string;

  @Prop({ type: String, enum: LISTING_TYPES, required: true, index: true })
  listingType: ListingType;

  @Prop({ type: Details, required: true })
  details: Details;

  @Prop({ required: true, index: true })
  category: string;

  @Prop({ index: true })
  subcategory?: string;

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({ type: [String], default: [] })
  images: string[];

  @Prop({ type: ProductPreviews, default: {} })
  previews?: ProductPreviews;

  @Prop({ type: String, default: '1.0.0' })
  assetVersion: string;

  @Prop({ type: [VersionEntry], default: [] })
  versionHistory: VersionEntry[];

  @Prop({ type: [CommissionAddon], default: [] })
  addons: CommissionAddon[];

  @Prop({ type: Number, default: null })
  extraRevisionPriceUsd?: number | null;

  @Prop({ type: Boolean, default: false })
  requireAcceptance?: boolean;

  @Prop({ type: String, enum: PRICING_MODES, default: 'fixed' })
  pricingMode: PricingMode;

  @Prop({ type: [String], default: [] })
  bundleProductIds: string[];

  @Prop({ required: true, min: 0 })
  priceUsd: number;

  @Prop({ type: Number, default: null })
  compareAtUsd: number | null;

  /**
   * Set when the creator priced the listing in taka, so buyers see exactly that amount instead
   * of one converted through whole US cents. Dollars stay the common base for sorting and filters.
   */
  @Prop({ type: Number, default: null })
  priceBdt: number | null;

  @Prop({ type: Number, default: null })
  compareAtBdt: number | null;

  @Prop({ type: [ProductOption], default: [] })
  options: ProductOption[];

  @Prop({ type: [Variant], default: [] })
  variants: Variant[];

  /** Licenses for sale or open commission slots; kept in sync for fast "available" filters. */
  @Prop({ default: 0, index: true })
  totalStock: number;

  @Prop({ type: String, enum: PRODUCT_STATUSES, default: 'draft', index: true })
  status: ProductStatus;

  /** The whole store is suspended: nothing of it is shown or sold, whatever `status` says. */
  @Prop({ default: false })
  storeSuspended: boolean;

  @Prop({ default: 0 })
  ratingAvg: number;

  @Prop({ default: 0 })
  ratingCount: number;

  @Prop({ default: 0 })
  salesCount: number;

  createdAt: Date;
  updatedAt: Date;
}

/** What shoppers can see and buy. */
export const LIVE = { status: 'active' as const, storeSuspended: { $ne: true } };

export type ProductDocument = HydratedDocument<Product>;
export const ProductSchema = SchemaFactory.createForClass(Product);
ProductSchema.index({ 'variants.sku': 1 }, { unique: true });
ProductSchema.index({ status: 1, category: 1, priceUsd: 1 });
ProductSchema.index({ status: 1, createdAt: -1 });
ProductSchema.index({ status: 1, 'details.game': 1 });
// Fallback full-text index when Atlas Search is not available.
ProductSchema.index(
  { title: 'text', storeName: 'text', tags: 'text', description: 'text' },
  { weights: { title: 8, storeName: 5, tags: 3, description: 1 }, name: 'products_text' },
);
