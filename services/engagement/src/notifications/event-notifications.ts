import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { TradeEvent } from '@arcedia/contracts';
import { EventBus } from '@arcedia/service-kit';
import { ServiceClients } from '../clients/clients.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { Conversation, CreatorFollow, StoreOwner, WishlistItem } from '../schemas.js';
import { NotificationsService } from './notifications.service.js';

/** Turns platform events into notifications for buyers and sellers. */
@Injectable()
export class EventNotifications implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly notifications: NotificationsService,
    private readonly clients: ServiceClients,
    private readonly realtime: RealtimeGateway,
    @InjectModel(StoreOwner.name) private readonly stores: Model<StoreOwner>,
    @InjectModel(WishlistItem.name) private readonly wishlist: Model<WishlistItem>,
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(CreatorFollow.name) private readonly follows: Model<CreatorFollow>,
  ) {}

  private async ownerOf(storeId: string) {
    return (await this.stores.findById(storeId).lean())?.ownerId;
  }

  onModuleInit() {
    const orderLink = (id: string) => `/account/orders/${id}`;

    this.bus.on('user.registered', ({ data }) =>
      this.notifications.notify(data.userId, 'welcome', { name: data.name }, '/', true),
    );

    // BIZ-09: Email verification OTP delivery — strictly out-of-band email only (never in-app/WS!)
    this.bus.on('user.verification_requested', ({ data }) =>
      this.notifications.sendEmailOnly(
        { email: data.email, locale: data.locale },
        'email_verification',
        { code: data.code },
        '/account',
      ),
    );

    this.bus.on('store.opened', async ({ data }) => {
      await this.stores.updateOne(
        { _id: data.storeId },
        { ownerId: data.ownerId, name: data.name, slug: data.slug },
        { upsert: true },
      );
    });
    this.bus.on('store.updated', async ({ data }) => {
      await Promise.all([
        this.stores.updateOne({ _id: data.storeId }, { name: data.name, slug: data.slug }),
        this.conversations.updateMany(
          { storeId: data.storeId },
          { $set: { storeName: data.name } },
        ),
      ]);
    });

    this.bus.on('order.paid', async ({ data }) => {
      const order = await this.clients.order(data.orderId);
      await this.notifications.notify(
        data.buyerId,
        'order_paid',
        { number: order?.number ?? '' },
        orderLink(data.orderId),
        true,
      );
    });

    // Open trade pages of both sides refresh as soon as anything changes.
    for (const type of [
      'trade.funded',
      'trade.delivered',
      'trade.changes_requested',
      'trade.disputed',
      'trade.completed',
      'trade.refund_due',
      'trade.settled',
    ] as const)
      this.bus.on(type, async ({ data }) => {
        this.realtime.toUser(data.buyerId, 'trade', { tradeId: data.tradeId });
        this.realtime.toStore(data.storeId, 'trade', { tradeId: data.tradeId });
      });

    const tradeLink = (id: string) => `/trades/${id}`;
    const tellCreator = async (trade: TradeEvent, type: string) => {
      const owner = trade.repeat ? null : await this.ownerOf(trade.storeId);
      if (owner)
        await this.notifications.notify(
          owner,
          type,
          { title: trade.title },
          tradeLink(trade.tradeId),
          true,
        );
    };

    this.bus.on('trade.funded', ({ data }) => tellCreator(data, 'new_sale'));
    this.bus.on('trade.changes_requested', ({ data }) => tellCreator(data, 'changes_requested'));
    this.bus.on('trade.completed', ({ data }) => tellCreator(data, 'trade_completed'));
    this.bus.on('trade.refund_due', ({ data }) => tellCreator(data, 'trade_refunded'));
    this.bus.on('trade.delivered', ({ data }) =>
      this.notifications.notify(
        data.buyerId,
        'work_ready',
        { title: data.title },
        tradeLink(data.tradeId),
        true,
      ),
    );

    this.bus.on('order.cancelled', async ({ data }) => {
      const order = await this.clients.order(data.orderId);
      await this.notifications.notify(
        data.buyerId,
        'order_cancelled',
        { number: order?.number ?? '', reason: data.reason },
        orderLink(data.orderId),
        true,
      );
    });

    this.bus.on('refund.succeeded', async ({ data }) => {
      if (data.repeat) return;
      const order = await this.clients.order(data.orderId);
      if (order)
        await this.notifications.notify(
          order.buyerId,
          'refund',
          { number: order.number },
          orderLink(data.orderId),
          true,
        );
    });

    this.bus.on('dispute.opened', async ({ data }) => {
      const owner = await this.ownerOf(data.storeId);
      if (owner)
        await this.notifications.notify(
          owner,
          'dispute_opened',
          {},
          `/account/disputes/${data.disputeId}`,
        );
    });

    this.bus.on('dispute.resolved', async ({ data }) => {
      const order = await this.clients.order(data.orderId);
      if (order)
        await this.notifications.notify(
          order.buyerId,
          'dispute_resolved',
          { resolution: data.resolution },
          `/account/disputes/${data.disputeId}`,
        );
    });

    // Price alerts: everyone who saved the product at a higher price hears about the drop.
    this.bus.on('product.price_changed', async ({ data }) => {
      if (data.newPriceUsd >= data.oldPriceUsd) return;
      const watchers = await this.wishlist
        .find({ productId: data.productId, priceUsdAtAdd: { $gt: data.newPriceUsd } })
        .select({ userId: 1 })
        .limit(2000)
        .lean();
      await this.notifications.notifyMany(
        watchers.map((w) => w.userId),
        'price_drop',
        { title: data.title, productId: data.productId },
        '/wishlist',
        true,
      );
    });

    // BIZ-10: Patch / new asset version alerts for users tracking the listing.
    this.bus.on('product.version_released', async ({ data }) => {
      const watchers = await this.wishlist
        .find({ productId: data.productId })
        .select({ userId: 1 })
        .limit(2000)
        .lean();
      if (watchers.length === 0) return;
      await this.notifications.notifyMany(
        watchers.map((w) => w.userId),
        'asset_updated',
        { title: data.title, version: data.version, changelog: data.changelog },
        '/account/library',
        false,
      );
    });

    // BIZ-14: Notify followers when a creator publishes a new asset or commission.
    this.bus.on('product.published', async ({ data }) => {
      const followers = await this.follows
        .find({ storeId: data.storeId })
        .select({ userId: 1 })
        .limit(2000)
        .lean();
      if (followers.length === 0) return;
      await this.notifications.notifyMany(
        followers.map((f) => f.userId),
        'new_release',
        { title: data.title },
        data.slug ? `/p/${data.slug}` : '/search',
        false,
      );
    });
  }
}
