import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { AuthUser } from '@arcedia/service-kit';
import { ServiceClients } from '../clients/clients.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { Conversation, Message, StoreOwner } from '../schemas.js';
import { detectOffPlatformScam } from './scam-detector.js';

/** Buyer ↔ seller conversations (optionally about a product), delivered live over Socket.IO. */
@Injectable()
export class ChatService {
  constructor(
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(Message.name) private readonly messages: Model<Message>,
    @InjectModel(StoreOwner.name) private readonly stores: Model<StoreOwner>,
    private readonly realtime: RealtimeGateway,
    private readonly notifications: NotificationsService,
    private readonly clients: ServiceClients,
  ) {}

  private async access(id: string, user: AuthUser) {
    const conversation = await this.conversations.findById(id);
    if (!conversation) throw new NotFoundException('Conversation not found');
    if (conversation.buyerId === user.sub) return { conversation, role: 'buyer' as const };
    if (conversation.storeId === user.storeId) return { conversation, role: 'seller' as const };
    throw new ForbiddenException();
  }

  async start(
    user: AuthUser,
    input: { storeId: string; productId?: string; tradeId?: string; text: string },
  ) {
    const store = await this.stores.findById(input.storeId).lean();
    if (!store) throw new NotFoundException('Store not found');
    if (store.ownerId === user.sub)
      throw new ForbiddenException('You cannot message your own store');
    const product = input.productId
      ? (await this.clients.products([input.productId]))[0]
      : undefined;
    if (input.productId && (!product || product.store.id !== store._id)) {
      throw new BadRequestException('Product does not belong to this store');
    }
    const conversation = await this.conversations.findOneAndUpdate(
      { buyerId: user.sub, storeId: store._id, productId: product?.id ?? null },
      {
        $setOnInsert: {
          buyerName: user.name,
          storeName: store.name,
          productTitle: product?.title ?? null,
          productImage: product?.image ?? null,
        },
        ...(input.tradeId ? { $set: { tradeId: input.tradeId } } : {}),
      },
      { upsert: true, new: true },
    );
    return this.send(conversation._id, user, input.text);
  }

  async send(id: string, user: AuthUser, text: string) {
    const cleanText = text.trim();
    if (!cleanText) throw new BadRequestException('Message cannot be empty');
    const { conversation, role } = await this.access(id, user);
    const scam = detectOffPlatformScam(cleanText);
    const message = await this.messages.create({
      conversationId: id,
      senderId: user.sub,
      senderRole: role,
      text: cleanText,
      scamWarning: scam.warning,
      scamSignals: scam.signals,
    });
    // Atomic increment prevents lost unread counts under concurrent sends.
    const updated =
      (await this.conversations
        .findByIdAndUpdate(
          id,
          {
            $set: { lastMessage: message.text.slice(0, 140), lastAt: message.createdAt },
            $inc: role === 'buyer' ? { unreadSeller: 1 } : { unreadBuyer: 1 },
          },
          { new: true },
        )
        .lean()) ?? conversation.toObject();

    const payload = { conversation: updated, message: message.toObject() };
    if (role === 'buyer') {
      this.realtime.toStore(updated.storeId, 'message', payload);
      const store = await this.stores.findById(updated.storeId).lean();
      if (store)
        await this.notifications.notify(
          store.ownerId,
          'new_message',
          { from: updated.buyerName },
          `/messages/${id}`,
        );
    } else {
      this.realtime.toUser(updated.buyerId, 'message', payload);
      await this.notifications.notify(
        updated.buyerId,
        'new_message',
        { from: updated.storeName },
        `/messages/${id}`,
      );
    }
    this.realtime.toUser(user.sub, 'message', payload);
    return payload;
  }

  async list(user: AuthUser, as: 'buyer' | 'seller') {
    const filter = as === 'seller' ? { storeId: user.storeId ?? '-' } : { buyerId: user.sub };
    return this.conversations.find(filter).sort({ lastAt: -1 }).limit(50).lean();
  }

  async history(id: string, user: AuthUser, before?: string) {
    const { conversation, role } = await this.access(id, user);
    const clearedField = role === 'buyer' ? { unreadBuyer: 0 } : { unreadSeller: 0 };
    await this.conversations.updateOne({ _id: id }, { $set: clearedField });
    const filter: Record<string, unknown> = { conversationId: id };
    if (before) {
      const beforeDate = new Date(before);
      if (!Number.isNaN(beforeDate.getTime())) filter.createdAt = { $lt: beforeDate };
    }
    const page = await this.messages
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(100)
      .lean();
    const messages = page.reverse();
    return {
      conversation: { ...conversation.toObject(), ...clearedField },
      role,
      messages,
      nextCursor: page.length === 100 && messages[0]?.createdAt ? messages[0].createdAt : null,
    };
  }
}
