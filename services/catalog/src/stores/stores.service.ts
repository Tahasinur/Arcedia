import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { EventBus } from '@arcedia/service-kit';
import { Product } from '../products/product.schema.js';
import { StoreView } from './store.schema.js';

/** Keeps the local store read model (and the names copied onto products) in sync. */
@Injectable()
export class StoresProjection implements OnModuleInit {
  constructor(
    @InjectModel(StoreView.name) private readonly stores: Model<StoreView>,
    @InjectModel(Product.name) private readonly products: Model<Product>,
    private readonly bus: EventBus,
  ) {}

  onModuleInit() {
    this.bus.on('store.opened', async ({ data }) => {
      await this.stores.updateOne(
        { _id: data.storeId },
        { $set: { name: data.name, slug: data.slug } },
        { upsert: true },
      );
    });
    this.bus.on('store.status_changed', async ({ data }) => {
      const suspended = data.status === 'suspended';
      await this.stores.updateOne({ _id: data.storeId }, { $set: { suspended } });
      const listings = await this.products
        .find({ storeId: data.storeId, status: 'active' })
        .select({ title: 1, category: 1 })
        .lean();
      await this.products.updateMany(
        { storeId: data.storeId },
        { $set: { storeSuspended: suspended } },
      );
      // The assistant's index reads each listing again and drops or restores it.
      for (const p of listings)
        await this.bus.publish('product.updated', {
          productId: p._id,
          storeId: data.storeId,
          title: p.title,
          category: p.category,
        });
    });
    this.bus.on('store.updated', async ({ data }) => {
      await this.stores.updateOne(
        { _id: data.storeId },
        { $set: { name: data.name, slug: data.slug, logoUrl: data.logoUrl ?? null } },
        { upsert: true },
      );
      await this.products.updateMany(
        { storeId: data.storeId },
        { $set: { storeName: data.name, storeSlug: data.slug } },
      );
    });
  }
}
