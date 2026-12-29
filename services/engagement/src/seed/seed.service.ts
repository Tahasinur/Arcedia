import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { BUYERS, demoOrders, demoProducts, demoReviews, STORES } from '@arcedia/demo-data';
import { CONFIG, type EngagementConfig } from '../config.js';
import {
  Conversation,
  CreatorFollow,
  Message,
  Notification,
  Review,
  StoreOwner,
  WishlistItem,
} from '../schemas.js';

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: number; writeErrors?: Array<{ code?: number }> };
  if (err.code === 11000) return true;
  return Array.isArray(err.writeErrors) && err.writeErrors.length > 0
    ? err.writeErrors.every((e) => e.code === 11000)
    : false;
}

/** Imported reviews, store owners and a conversation so the demo has activity. */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectModel(Review.name) private readonly reviews: Model<Review>,
    @InjectModel(StoreOwner.name) private readonly stores: Model<StoreOwner>,
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(Message.name) private readonly messages: Model<Message>,
    @InjectModel(Notification.name) private readonly notifications: Model<Notification>,
    @InjectModel(CreatorFollow.name) private readonly follows: Model<CreatorFollow>,
    @InjectModel(WishlistItem.name) private readonly wishlist: Model<WishlistItem>,
    @Inject(CONFIG) private readonly config: EngagementConfig,
  ) {}

  async onApplicationBootstrap() {
    if (this.config.seed) await this.seed();
  }

  async seed() {
    if ((await this.stores.estimatedDocumentCount()) === 0) {
      try {
        await this.stores.insertMany(
          STORES.map((s) => ({ _id: s.id, ownerId: s.ownerId, name: s.name, slug: s.slug })),
          { ordered: false },
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
    if ((await this.reviews.estimatedDocumentCount()) > 0) return;
    try {
      await this.reviews.insertMany(
        demoReviews().map((r) => ({
          _id: r.id,
          productId: r.productId,
          storeId: r.storeId,
          authorId: null,
          authorName: r.authorName,
          rating: r.rating,
          comment: r.comment,
          verified: true,
          createdAt: new Date(r.createdAt),
        })),
        { ordered: false },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      return;
    }
    const buyer = BUYERS[0];
    const store = STORES[0];
    const allProducts = demoProducts();
    const product = allProducts.find((p) => p.storeId === store.id)!;
    const secondStore = STORES[1];
    const secondProduct = allProducts.find((p) => p.storeId === secondStore.id)!;
    const linkedTrade = demoOrders()
      .flatMap((o) => o.lines.map((l) => ({ buyerId: o.buyerId, ...l })))
      .find((l) => l.buyerId === buyer.id && l.storeId === secondStore.id);

    const conversation = await this.conversations.create({
      buyerId: buyer.id,
      buyerName: buyer.name,
      storeId: store.id,
      storeName: store.name,
      productId: product.id,
      productTitle: product.title,
      productImage: product.images[0],
      lastMessage: 'Hi Maya! Yes, the Godot project file is included and the autotiles are set up.',
      unreadBuyer: 1,
    });
    await this.messages.insertMany([
      {
        conversationId: conversation._id,
        senderId: buyer.id,
        senderRole: 'buyer',
        text: `Hi! Does the ${product.title} work with autotiles in Godot?`,
      },
      {
        conversationId: conversation._id,
        senderId: store.ownerId,
        senderRole: 'seller',
        text: 'Hi Maya! Yes, the Godot project file is included and the autotiles are set up.',
      },
    ]);

    const secondConv = await this.conversations.create({
      buyerId: buyer.id,
      buyerName: buyer.name,
      storeId: secondStore.id,
      storeName: secondStore.name,
      productId: secondProduct.id,
      productTitle: secondProduct.title,
      productImage: secondProduct.images[0],
      tradeId: linkedTrade?.tradeId ?? null,
      lastMessage:
        'Sketch milestone approved! Final files will land in the SafeTrade vault tonight.',
      unreadSeller: 1,
    });
    await this.messages.insertMany([
      {
        conversationId: secondConv._id,
        senderId: secondStore.ownerId,
        senderRole: 'seller',
        text: 'Uploaded the initial sketch milestone — let me know if the lighting matches your vision.',
      },
      {
        conversationId: secondConv._id,
        senderId: buyer.id,
        senderRole: 'buyer',
        text: 'Sketch milestone approved! Final files will land in the SafeTrade vault tonight.',
      },
    ]);

    // Seed creator follows across demo buyers & stores so follower counts and buttons work live.
    if ((await this.follows.estimatedDocumentCount()) === 0) {
      const followDocs: Array<{ userId: string; storeId: string }> = [];
      for (const [bIdx, b] of BUYERS.entries()) {
        for (const [sIdx, s] of STORES.entries()) {
          if ((bIdx + sIdx) % 2 === 0 || (bIdx === 0 && sIdx < 3)) {
            followDocs.push({ userId: b.id, storeId: s.id });
          }
        }
      }
      try {
        await this.follows.insertMany(followDocs, { ordered: false });
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }

    // Seed demo buyer wishlist (including price drops!).
    if ((await this.wishlist.estimatedDocumentCount()) === 0) {
      const picks = allProducts.slice(2, 6);
      try {
        await this.wishlist.insertMany(
          picks.map((p, idx) => ({
            userId: buyer.id,
            productId: p.id,
            priceUsdAtAdd: idx < 2 ? p.priceUsd + 600 : p.priceUsd,
          })),
          { ordered: false },
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }

    await this.notifications.insertMany([
      {
        userId: buyer.id,
        type: 'new_message',
        params: { from: store.name },
        link: `/messages/${conversation._id}`,
      },
      {
        userId: buyer.id,
        type: 'price_drop',
        params: { title: allProducts[2].title },
        link: `/p/${allProducts[2].slug}`,
      },
      {
        userId: buyer.id,
        type: 'asset_updated',
        params: { title: product.title, version: '1.2.0' },
        link: '/account/library',
      },
      {
        userId: store.ownerId,
        type: 'new_sale',
        params: { title: product.title },
        link: '/seller/orders',
      },
    ]);
    this.logger.log('demo reviews, conversations, follows, wishlist and notifications loaded');
  }
}
