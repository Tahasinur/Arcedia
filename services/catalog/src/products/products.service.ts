import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, PipelineStage, QueryFilter } from 'mongoose';
import { randomBytes } from 'node:crypto';
import {
  isValidPaidPrice,
  listingProblem,
  MIN_PAID_PRICE_BDT,
  MIN_PAID_PRICE_USD,
  TAX_RATE,
  type Currency,
  type ListingDetails,
  type ListingType,
  type Money,
  type PricingMode,
} from '@arcedia/contracts';
import { CATEGORIES, SUBCATEGORY_NAMES } from '@arcedia/demo-data';
import { EventBus, type AuthUser } from '@arcedia/service-kit';
import { CONFIG, type CatalogConfig } from '../config.js';
import { RatesService } from '../currency/rates.service.js';
import { StoreView } from '../stores/store.schema.js';
import type {
  CreateProductDto,
  PublishVersionDto,
  QuoteItemDto,
  UpdateProductDto,
} from './dto/product.dto.js';
import type { ProductQueryDto } from './dto/query.dto.js';
import { LIVE, Product, type ProductDocument, type ProductStatus } from './product.schema.js';

const SEARCH_INDEX = 'products_search';

type ProductSummary = ReturnType<ProductsService['summary']>;

export interface SearchResult {
  items: ProductSummary[];
  total: number;
  page: number;
  pages: number;
  currency: Currency;
  facets: {
    categories: { slug: string; count: number }[];
    types: { slug: string; count: number }[];
    engines: { slug: string; count: number }[];
    games: { slug: string; count: number }[];
    licenses: { slug: string; count: number }[];
    price: { min: number | null; max: number | null } | null;
  };
}

export interface Suggestion {
  slug: string;
  title: string;
  image?: string;
}

const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80);

@Injectable()
export class ProductsService implements OnModuleInit {
  private readonly logger = new Logger(ProductsService.name);
  private atlasSearch = false;

  constructor(
    @InjectModel(Product.name) private readonly products: Model<Product>,
    @InjectModel(StoreView.name) private readonly stores: Model<StoreView>,
    @Inject(CONFIG) private readonly config: CatalogConfig,
    private readonly rates: RatesService,
    private readonly bus: EventBus,
  ) {}

  async onModuleInit() {
    await this.products.syncIndexes();
    if (this.config.useAtlasSearch) await this.ensureSearchIndex();
  }

  /**
   * Atlas Search (Lucene) gives typo tolerance and autocomplete. It exists on Atlas and on
   * the Atlas Local image; on plain MongoDB we fall back to the `$text` index.
   */
  private async ensureSearchIndex() {
    try {
      const existing = await this.products.collection.listSearchIndexes(SEARCH_INDEX).toArray();
      if (existing.length === 0) {
        await this.products.collection.createSearchIndex({
          name: SEARCH_INDEX,
          definition: {
            mappings: {
              dynamic: false,
              fields: {
                title: [{ type: 'string' }, { type: 'autocomplete', tokenization: 'edgeGram' }],
                storeName: { type: 'string' },
                tags: { type: 'string' },
                description: { type: 'string' },
              },
            },
          },
        });
      }
      this.atlasSearch = true;
      this.logger.log('Atlas Search enabled');
    } catch (error) {
      this.logger.warn(`Atlas Search unavailable, using $text: ${String(error).slice(0, 120)}`);
    }
  }

  // ---------- shaping ----------

  private money(amountUsd: number | null, amountBdt: number | null, currency: Currency) {
    if (amountUsd === null) return null;
    if (currency === 'BDT' && amountBdt) return amountBdt;
    return this.rates.fromUsd(amountUsd, currency);
  }

  /** What is stored for a price the creator typed. Allows $0 for free/pwyw; paid floors checked separately. */
  private stored(price: Money | null | undefined) {
    if (!price) return { usd: null, bdt: null };
    if (price.amount === 0) {
      return { usd: 0, bdt: price.currency === 'BDT' ? 0 : null };
    }
    const usd = this.rates.toUsd(price.amount, price.currency);
    if (usd < 1) throw new BadRequestException('Price must be at least $0.01 USD');
    return {
      usd,
      bdt: price.currency === 'BDT' ? price.amount : null,
    };
  }

  private assertValidCompareAt(priceUsd: number, compareAtUsd: number | null) {
    if (compareAtUsd !== null && compareAtUsd <= priceUsd) {
      throw new BadRequestException('Compare-at price must be higher than the selling price');
    }
  }

  /** The currency the creator chose for this listing. */
  private ownCurrency(p: Product): Currency {
    return p.priceBdt ? 'BDT' : 'USD';
  }

  summary(p: Product, currency: Currency) {
    return {
      id: p._id,
      slug: p.slug,
      title: p.title,
      listingType: p.listingType,
      details: p.details,
      category: p.category,
      image: p.images[0] ?? null,
      price: this.money(p.priceUsd, p.priceBdt, currency),
      compareAt: this.money(p.compareAtUsd, p.compareAtBdt, currency),
      currency,
      pricingMode: p.pricingMode ?? 'fixed',
      bundleCount: p.bundleProductIds?.length ?? 0,
      rating: { avg: p.ratingAvg, count: p.ratingCount },
      store: { id: p.storeId, name: p.storeName, slug: p.storeSlug },
      inStock: p.totalStock > 0,
    };
  }

  detail(p: Product, currency: Currency) {
    return {
      ...this.summary(p, currency),
      description: p.description,
      subcategory: p.subcategory,
      tags: p.tags,
      images: p.images,
      previews: p.previews ?? {},
      assetVersion: p.assetVersion ?? '1.0.0',
      versionHistory: p.versionHistory ?? [],
      addons: p.addons ?? [],
      extraRevisionPriceUsd: p.extraRevisionPriceUsd ?? null,
      requireAcceptance: Boolean(p.requireAcceptance),
      bundleProductIds: p.bundleProductIds ?? [],
      options: p.options,
      variants: p.variants.map((v) => ({ sku: v.sku, options: v.options, stock: v.stock })),
      taxRate: TAX_RATE,
      priceUsd: p.priceUsd,
      status: p.status,
      salesCount: p.salesCount,
      createdAt: p.createdAt,
    };
  }

  // ---------- public reads ----------

  categories() {
    return this.products
      .aggregate<{ _id: { category: string; subcategory: string }; count: number }>([
        { $match: LIVE },
        {
          $group: {
            _id: { category: '$category', subcategory: '$subcategory' },
            count: { $sum: 1 },
          },
        },
      ])
      .then((rows) =>
        CATEGORIES.map((c) => {
          const subs = rows.filter((r) => r._id.category === c.slug);
          return {
            slug: c.slug,
            name: c.name,
            icon: c.icon,
            count: subs.reduce((n, r) => n + r.count, 0),
            subcategories: c.subcategories
              .map((s) => ({
                slug: s,
                name: SUBCATEGORY_NAMES[s] ?? { en: s, es: s },
                count: subs.find((r) => r._id.subcategory === s)?.count ?? 0,
              }))
              .filter((s) => s.count > 0),
          };
        }),
      );
  }

  async search(query: ProductQueryDto): Promise<SearchResult> {
    const currency = query.currency ?? 'USD';
    const page = query.page ?? 1;
    const limit = query.limit ?? 24;

    const filter: QueryFilter<Product> = { ...LIVE };
    if (query.category) filter.category = query.category;
    if (query.subcategory) filter.subcategory = query.subcategory;
    if (query.store) filter.storeSlug = query.store;
    if (query.type) filter.listingType = query.type;
    if (query.engine)
      filter['details.engines'] = query.engine === 'any' ? 'any' : { $in: [query.engine, 'any'] };
    if (query.game) filter['details.game'] = query.game;
    if (query.license) filter['details.license'] = query.license;
    if (query.minRating) filter.ratingAvg = { $gte: query.minRating };
    if (query.inStock) filter.totalStock = { $gt: 0 };
    if (query.onSale) filter.compareAtUsd = { $ne: null };
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      filter.priceUsd = {};
      if (query.minPrice !== undefined)
        filter.priceUsd.$gte = this.rates.toUsd(query.minPrice * 100, currency);
      if (query.maxPrice !== undefined)
        filter.priceUsd.$lte = this.rates.toUsd(query.maxPrice * 100, currency);
    }

    const text = query.q?.trim();
    const pipeline: PipelineStage[] = [];
    let sort: Record<string, 1 | -1> | undefined;
    const sortBy = query.sort ?? (text ? 'relevance' : 'bestselling');

    if (text && this.atlasSearch) {
      pipeline.push({
        $search: {
          index: SEARCH_INDEX,
          compound: {
            should: [
              { autocomplete: { query: text, path: 'title', score: { boost: { value: 3 } } } },
              {
                text: {
                  query: text,
                  path: ['title', 'storeName', 'tags', 'description'],
                  fuzzy: { maxEdits: 1, prefixLength: 2 },
                },
              },
            ],
            minimumShouldMatch: 1,
          },
        },
      } as PipelineStage);
      pipeline.push({ $addFields: { score: { $meta: 'searchScore' } } });
    } else if (text) {
      filter.$text = { $search: text };
      pipeline.push({ $match: filter }, { $addFields: { score: { $meta: 'textScore' } } });
    }
    if (!text || this.atlasSearch) pipeline.push({ $match: filter });

    sort = {
      relevance: text ? { score: -1 as const } : { salesCount: -1 as const },
      newest: { createdAt: -1 as const },
      price_asc: { priceUsd: 1 as const },
      price_desc: { priceUsd: -1 as const },
      rating: { ratingAvg: -1 as const, ratingCount: -1 as const },
      bestselling: { salesCount: -1 as const },
    }[sortBy];

    const countBy = (field: string) => [
      { $match: { [field]: { $ne: null } } },
      { $unwind: `$${field}` },
      { $group: { _id: `$${field}`, count: { $sum: 1 } } },
      { $sort: { count: -1 as const, _id: 1 as const } },
    ];
    pipeline.push({
      $facet: {
        items: [{ $sort: { ...sort, _id: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'n' }],
        categories: countBy('category'),
        types: countBy('listingType'),
        engines: countBy('details.engines'),
        games: countBy('details.game'),
        licenses: countBy('details.license'),
        price: [{ $group: { _id: null, min: { $min: '$priceUsd' }, max: { $max: '$priceUsd' } } }],
      },
    });

    let result: {
      items: Product[];
      total: { n: number }[];
      price: { min: number; max: number }[];
    } & Record<
      'categories' | 'types' | 'engines' | 'games' | 'licenses',
      { _id: string; count: number }[]
    >;
    try {
      [result] = await this.products.aggregate(pipeline);
    } catch (error) {
      if (!this.atlasSearch || !text) throw error;
      // The search index may still be building right after a fresh deploy.
      this.logger.warn(
        `Atlas Search query failed, retrying with $text: ${String(error).slice(0, 100)}`,
      );
      this.atlasSearch = false;
      return this.search(query);
    }

    const facet = (rows: { _id: string; count: number }[]) =>
      rows.map((r) => ({ slug: r._id, count: r.count }));
    const total = result.total[0]?.n ?? 0;
    return {
      items: result.items.map((p) => this.summary(p, currency)),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      currency,
      facets: {
        categories: facet(result.categories),
        types: facet(result.types),
        engines: facet(result.engines),
        games: facet(result.games),
        licenses: facet(result.licenses),
        price: result.price[0]
          ? {
              min: this.money(result.price[0].min, null, currency),
              max: this.money(result.price[0].max, null, currency),
            }
          : null,
      },
    };
  }

  /** Autocomplete for the search box. */
  async suggest(q: string): Promise<Suggestion[]> {
    const text = q.trim();
    if (text.length < 2) return [];
    const pipeline: PipelineStage[] = this.atlasSearch
      ? [
          {
            $search: {
              index: SEARCH_INDEX,
              autocomplete: { query: text, path: 'title', fuzzy: { maxEdits: 1 } },
            },
          } as PipelineStage,
          { $match: LIVE },
        ]
      : [
          {
            $match: {
              ...LIVE,
              title: { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
            },
          },
        ];
    pipeline.push(
      { $limit: 8 },
      { $project: { _id: 0, slug: 1, title: 1, image: { $first: '$images' } } },
    );
    try {
      return await this.products.aggregate(pipeline);
    } catch (error) {
      if (!this.atlasSearch) throw error;
      this.atlasSearch = false;
      return this.suggest(q);
    }
  }

  async bySlug(slug: string, currency: Currency) {
    const product = await this.products.findOne({ slug, ...LIVE }).lean();
    if (!product) throw new NotFoundException('Product not found');
    const store = await this.stores.findById(product.storeId).lean();
    return {
      ...this.detail(product, currency),
      store: {
        ...this.summary(product, currency).store,
        ...(store && { city: store.city, logoUrl: store.logoUrl, accentColor: store.accentColor }),
      },
    };
  }

  async byIds(ids: string[], currency: Currency) {
    const found = await this.products.find({ _id: { $in: ids.slice(0, 100) }, ...LIVE }).lean();
    return found.map((p) => this.summary(p, currency));
  }

  async related(slug: string, currency: Currency) {
    const product = await this.products.findOne({ slug, ...LIVE }).lean();
    if (!product) throw new NotFoundException();
    const items = await this.products
      .find({ _id: { $ne: product._id }, ...LIVE, category: product.category })
      .sort({ salesCount: -1 })
      .limit(8)
      .lean();
    return items.map((p) => this.summary(p, currency));
  }

  /**
   * Searchable text of active products, for the AI service's embeddings. With `ids`, returns
   * those products whatever their status, so the caller can drop the unpublished ones.
   */
  async export(ids?: string[], limit?: number, skip?: number) {
    const filter: QueryFilter<Product> = ids?.length
      ? { _id: { $in: ids.slice(0, 500) } }
      : { ...LIVE };
    const safeLimit = Math.min(
      2000,
      Math.max(1, Number.isFinite(limit) ? Math.floor(Number(limit)) : 2000),
    );
    const safeSkip = Math.max(0, Number.isFinite(skip) ? Math.floor(Number(skip)) : 0);
    const rows = await this.products
      .find(filter)
      .select({
        slug: 1,
        title: 1,
        description: 1,
        listingType: 1,
        details: 1,
        category: 1,
        subcategory: 1,
        tags: 1,
        storeId: 1,
        storeName: 1,
        priceUsd: 1,
        ratingAvg: 1,
        salesCount: 1,
        status: 1,
        storeSuspended: 1,
        updatedAt: 1,
      })
      .sort({ _id: 1 })
      .skip(safeSkip)
      .limit(safeLimit)
      .lean();
    return rows.map(({ _id, storeSuspended, status, ...rest }) => ({
      id: _id,
      ...rest,
      status: storeSuspended ? 'suspended' : status,
    }));
  }

  /** Authoritative prices and availability for checkout (called by orders). */
  async quote(items: QuoteItemDto[]) {
    const products = await this.products
      .find({ _id: { $in: items.map((i) => i.productId) } })
      .lean();
    return items.map((item) => {
      const product = products.find((p) => p._id === item.productId);
      const variant = product?.variants.find((v) => v.sku === item.sku);
      if (!product || !variant || product.status !== 'active' || product.storeSuspended) {
        return { ...item, available: false, reason: 'not_found' as const };
      }
      // Each commission is its own piece of work, so it is ordered one at a time.
      const reason =
        product.listingType === 'commission' && item.quantity > 1
          ? ('one_per_order' as const)
          : variant.stock < item.quantity
            ? ('insufficient_stock' as const)
            : null;
      return {
        ...item,
        available: reason === null,
        reason,
        listingType: product.listingType,
        stock: variant.stock,
        title: product.title,
        image: product.images[0] ?? null,
        options: variant.options,
        storeId: product.storeId,
        storeName: product.storeName,
        category: product.category,
        deliveryDays: product.details.deliveryDays,
        revisions: product.details.revisions,
        license: product.details.license,
        assetVersion: product.assetVersion ?? '1.0.0',
        requireAcceptance: Boolean(product.requireAcceptance),
        unitPriceUsd: product.priceUsd,
        unitPriceBdt: product.priceBdt ?? null,
      };
    });
  }

  // ---------- seller ----------

  private async owned(id: string, user: AuthUser): Promise<ProductDocument> {
    const product = await this.products.findById(id);
    if (!product) throw new NotFoundException('Product not found');
    const isAdmin = user.roles.includes('admin');
    if (product.storeId !== user.storeId && !isAdmin) throw new ForbiddenException();
    return product;
  }

  private checkRules(type: ListingType, category: string, details: ListingDetails) {
    const problem = listingProblem(type, category, details);
    if (problem) throw new BadRequestException(problem);
  }

  private async uniqueSlug(title: string) {
    const base = slugify(title) || 'product';
    const exists = await this.products.exists({ slug: base });
    return exists ? `${base}-${randomBytes(3).toString('hex')}` : base;
  }

  private normaliseVariants(
    variants: { sku?: string; options: Record<string, string>; stock: number }[],
    slug: string,
  ) {
    const skus = new Set<string>();
    return variants.map((v, i) => {
      const sku = (
        v.sku ??
        `${slug.slice(0, 20)}-${Object.values(v.options).join('-') || i + 1}-${randomBytes(2).toString('hex')}`
      )
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '');
      if (sku.length < 2) throw new BadRequestException('SKU must contain at least 2 characters');
      if (skus.has(sku)) throw new BadRequestException(`Duplicate SKU ${sku}`);
      skus.add(sku);
      return { sku, options: v.options, stock: v.stock };
    });
  }

  async sellerList(user: AuthUser, status?: ProductStatus) {
    if (!user.storeId) return [];
    const filter: QueryFilter<Product> = { storeId: user.storeId };
    if (status) filter.status = status;
    const items = await this.products.find(filter).sort({ updatedAt: -1 }).limit(200).lean();
    return items.map((p) => ({
      ...this.summary(p, this.ownCurrency(p)),
      status: p.status,
      totalStock: p.totalStock,
      salesCount: p.salesCount,
      priceUsd: p.priceUsd,
      updatedAt: p.updatedAt,
      lowStock: p.variants.some((v) => v.stock <= 3),
    }));
  }

  async sellerGet(id: string, user: AuthUser) {
    const product = await this.owned(id, user);
    return this.detail(product, this.ownCurrency(product));
  }

  private assertValidPricing(mode: PricingMode, price: { amount: number; currency: Currency }) {
    if (mode === 'free') {
      if (price.amount !== 0) throw new BadRequestException('Free listings must be priced at 0');
      return;
    }
    if (mode === 'pwyw') {
      if (price.amount === 0) return;
      if (!isValidPaidPrice(price.amount, price.currency)) {
        throw new BadRequestException(
          'Pay-What-You-Want suggested price must be 0 or meet the paid minimum price floor',
        );
      }
      return;
    }
    if (!isValidPaidPrice(price.amount, price.currency)) {
      const floor =
        price.currency === 'BDT'
          ? `৳${MIN_PAID_PRICE_BDT / 100}`
          : `$${(MIN_PAID_PRICE_USD / 100).toFixed(2)}`;
      throw new BadRequestException(
        `Paid listings must be at least ${floor} to prevent negative-margin processing fees (use Free or Pay-What-You-Want for $0 items)`,
      );
    }
  }

  async create(dto: CreateProductDto, user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    this.checkRules(dto.listingType, dto.category, dto.details);
    const pricingMode: PricingMode = dto.pricingMode ?? 'fixed';
    this.assertValidPricing(pricingMode, dto.price);
    const store = await this.stores.findById(user.storeId).lean();
    if (!store) throw new ConflictException('Store is not ready yet, try again in a few seconds');
    if (store.suspended) throw new ForbiddenException('This store is suspended');
    const slug = await this.uniqueSlug(dto.title);
    const variants = this.normaliseVariants(dto.variants, slug);
    const price = this.stored(dto.price);
    const compareAt = this.stored(dto.compareAt);
    if (pricingMode === 'fixed') this.assertValidCompareAt(price.usd!, compareAt.usd);
    try {
      const product = await this.products.create({
        storeId: store._id,
        storeName: store.name,
        storeSlug: store.slug,
        slug,
        title: dto.title,
        description: dto.description,
        listingType: dto.listingType,
        details: dto.details,
        category: dto.category,
        subcategory: dto.subcategory,
        tags: dto.tags ?? [],
        images: dto.images,
        previews: dto.previews ?? {},
        assetVersion: dto.assetVersion ?? '1.0.0',
        versionHistory: [
          {
            version: dto.assetVersion ?? '1.0.0',
            changelog: 'Initial release',
            releasedAt: new Date(),
          },
        ],
        addons: dto.addons ?? [],
        extraRevisionPriceUsd: dto.extraRevisionPriceUsd ?? null,
        requireAcceptance: Boolean(dto.requireAcceptance),
        pricingMode,
        bundleProductIds: dto.bundleProductIds ?? [],
        priceUsd: price.usd!,
        priceBdt: price.bdt,
        compareAtUsd: compareAt.usd,
        compareAtBdt: compareAt.bdt,
        options: dto.options ?? [],
        variants,
        totalStock: variants.reduce((n, v) => n + v.stock, 0),
        status: dto.status ?? 'draft',
      });
      if (product.status === 'active') await this.publishPublished(product);
      return this.detail(product.toObject(), this.ownCurrency(product));
    } catch (error) {
      if (String(error).includes('E11000'))
        throw new ConflictException('A variant SKU is already in use');
      throw error;
    }
  }

  async update(id: string, dto: UpdateProductDto, user: AuthUser) {
    const product = await this.owned(id, user);
    if (product.status === 'blocked')
      throw new ForbiddenException('This product was blocked by moderation');
    if (!user.roles.includes('admin')) {
      const store = await this.stores.findById(product.storeId).lean();
      if (product.storeSuspended || store?.suspended) {
        throw new ForbiddenException('This store is suspended');
      }
    }
    const wasActive = product.status === 'active';
    const oldPrice = product.priceUsd;

    const { price, compareAt, variants, ...rest } = dto;
    // DTO class fields exist even when omitted; only apply what the client actually sent.
    Object.assign(
      product,
      Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
    );
    if (price) {
      this.assertValidPricing((product.pricingMode ?? 'fixed') as PricingMode, price);
      const next = this.stored(price);
      product.priceUsd = next.usd!;
      product.priceBdt = next.bdt;
    } else {
      // Re-validate effective price when pricingMode changes without resending price.
      const effectiveCurrency = this.ownCurrency(product);
      const effectiveAmount =
        effectiveCurrency === 'BDT' && product.priceBdt != null
          ? product.priceBdt
          : product.priceUsd;
      this.assertValidPricing((product.pricingMode ?? 'fixed') as PricingMode, {
        amount: effectiveAmount,
        currency: effectiveCurrency,
      });
    }
    if (compareAt !== undefined) {
      const next = this.stored(compareAt);
      product.compareAtUsd = next.usd;
      product.compareAtBdt = next.bdt;
    }
    if ((product.pricingMode ?? 'fixed') === 'fixed') {
      this.assertValidCompareAt(product.priceUsd, product.compareAtUsd ?? null);
    }
    if (variants) {
      product.variants = this.normaliseVariants(variants, product.slug) as never;
      product.totalStock = variants.reduce((n, v) => n + v.stock, 0);
    }
    this.checkRules(product.listingType, product.category, product.details);
    try {
      await product.save();
    } catch (error) {
      if (String(error).includes('E11000'))
        throw new ConflictException('A variant SKU is already in use');
      throw error;
    }

    const isActive = product.status === 'active';
    if (isActive && !wasActive) await this.publishPublished(product);
    else if (!isActive && wasActive) {
      await this.bus.publish('product.unpublished', {
        productId: product._id,
        storeId: product.storeId,
      });
    } else if (isActive) {
      await this.bus.publish('product.updated', {
        productId: product._id,
        storeId: product.storeId,
        title: product.title,
        category: product.category,
      });
    }
    if (isActive && wasActive && product.priceUsd !== oldPrice) {
      await this.bus.publish('product.price_changed', {
        productId: product._id,
        title: product.title,
        oldPriceUsd: oldPrice,
        newPriceUsd: product.priceUsd,
      });
    }
    return this.detail(product.toObject(), this.ownCurrency(product));
  }

  /** BIZ-10: Publishes a new semantic asset version with changelog and notifies past buyers. */
  async publishVersion(id: string, dto: PublishVersionDto, user: AuthUser) {
    const product = await this.owned(id, user);
    if (product.status === 'blocked')
      throw new ForbiddenException('This product was blocked by moderation');
    if (!user.roles.includes('admin')) {
      const store = await this.stores.findById(product.storeId).lean();
      if (product.storeSuspended || store?.suspended) {
        throw new ForbiddenException('This store is suspended');
      }
    }
    product.assetVersion = dto.version.trim();
    product.versionHistory = [
      { version: dto.version.trim(), changelog: dto.changelog.trim(), releasedAt: new Date() },
      ...(product.versionHistory ?? []),
    ].slice(0, 50);
    await product.save();
    await this.bus.publish('product.version_released', {
      productId: product._id,
      storeId: product.storeId,
      title: product.title,
      version: product.assetVersion,
      changelog: dto.changelog.trim(),
    });
    return this.detail(product.toObject(), this.ownCurrency(product));
  }

  private publishPublished(product: Product) {
    return this.bus.publish('product.published', {
      productId: product._id,
      storeId: product.storeId,
      slug: product.slug,
      title: product.title,
      category: product.category,
      priceUsd: product.priceUsd,
      imageUrl: product.images[0],
    });
  }

  // ---------- admin ----------

  async adminList(status?: ProductStatus, q?: string) {
    const filter: QueryFilter<Product> = {};
    if (status) filter.status = status;
    if (q) filter.title = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const items = await this.products.find(filter).sort({ updatedAt: -1 }).limit(100).lean();
    return items.map((p) => ({
      ...this.summary(p, 'USD'),
      status: p.status,
      updatedAt: p.updatedAt,
    }));
  }

  async moderate(id: string, status: 'active' | 'blocked') {
    const product = await this.products.findByIdAndUpdate(id, { status }, { new: true });
    if (!product) throw new NotFoundException();
    if (status === 'blocked') {
      await this.bus.publish('product.unpublished', { productId: id, storeId: product.storeId });
    } else {
      await this.publishPublished(product);
    }
    return { id, status };
  }

  async stats() {
    const [row] = await this.products.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          outOfStock: { $sum: { $cond: [{ $lte: ['$totalStock', 0] }, 1, 0] } },
          units: { $sum: '$totalStock' },
        },
      },
    ]);
    return row ?? { total: 0, active: 0, outOfStock: 0, units: 0 };
  }

  // ---------- event projections ----------

  async applyRating(productId: string, rating: number) {
    // Atomic MongoDB aggregation-pipeline update prevents lost updates under concurrent reviews.
    await this.products.updateOne({ _id: productId }, [
      {
        $set: {
          ratingAvg: {
            $round: [
              {
                $divide: [
                  {
                    $add: [
                      {
                        $multiply: [
                          { $ifNull: ['$ratingAvg', 0] },
                          { $ifNull: ['$ratingCount', 0] },
                        ],
                      },
                      rating,
                    ],
                  },
                  { $add: [{ $ifNull: ['$ratingCount', 0] }, 1] },
                ],
              },
              2,
            ],
          },
          ratingCount: { $add: [{ $ifNull: ['$ratingCount', 0] }, 1] },
        },
      },
    ]);
  }
}
