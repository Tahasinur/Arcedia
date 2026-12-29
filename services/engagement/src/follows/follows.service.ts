import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { CreatorFollow } from '../schemas.js';

/** Follow Creator + release notification subscriptions (BIZ-14). */
@Injectable()
export class FollowsService {
  constructor(@InjectModel(CreatorFollow.name) private readonly follows: Model<CreatorFollow>) {}

  async follow(userId: string, storeId: string) {
    await this.follows.updateOne(
      { userId, storeId },
      { $setOnInsert: { userId, storeId } },
      { upsert: true },
    );
    return this.status(storeId, userId);
  }

  async unfollow(userId: string, storeId: string) {
    await this.follows.deleteOne({ userId, storeId });
    return this.status(storeId, userId);
  }

  async mine(userId: string) {
    const rows = await this.follows.find({ userId }).sort({ createdAt: -1 }).limit(200).lean();
    return rows.map((r) => ({ storeId: r.storeId, followedAt: r.createdAt }));
  }

  async status(storeId: string, userId?: string) {
    const [count, mine] = await Promise.all([
      this.follows.countDocuments({ storeId }),
      userId ? this.follows.exists({ userId, storeId }) : Promise.resolve(null),
    ]);
    return { storeId, count, following: Boolean(mine) };
  }
}
