import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ApiBearerAuth, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import type { Model } from 'mongoose';
import { CurrentUser, type AuthUser } from '@arcedia/service-kit';
import { ServiceClients } from '../clients/clients.js';
import { WishlistItem } from '../schemas.js';

class AddDto {
  @ApiProperty() @IsString() productId: string;
}

@ApiTags('wishlist')
@ApiBearerAuth()
@Controller('wishlist')
export class WishlistController {
  constructor(
    @InjectModel(WishlistItem.name) private readonly items: Model<WishlistItem>,
    private readonly clients: ServiceClients,
  ) {}

  /** Saved products with their current price, and how much it dropped since they were saved. */
  @Get()
  @ApiQuery({ name: 'currency', enum: ['BDT', 'USD'], required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async list(
    @CurrentUser() user: AuthUser,
    @Query('currency') currency?: string,
    @Query('page') rawPage?: string,
    @Query('limit') rawLimit?: string,
  ) {
    const page = Math.min(200, Math.max(1, Math.floor(Number(rawPage) || 1)));
    const limit = Math.min(200, Math.max(1, Math.floor(Number(rawLimit) || 200)));
    const saved = await this.items
      .find({ userId: user.sub })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
    const ids = saved.map((s) => s.productId);
    const cur = currency === 'BDT' ? 'BDT' : 'USD';
    // Catalog /products/by-ids caps requests at 100 IDs: chunk cleanly so large wishlists never blank out.
    const fetchChunked = async (targetCur: 'BDT' | 'USD') => {
      const results = [];
      for (let i = 0; i < ids.length; i += 100) {
        results.push(...(await this.clients.products(ids.slice(i, i + 100), targetCur)));
      }
      return results;
    };
    const [local, usd] = await Promise.all([
      fetchChunked(cur),
      cur === 'USD' ? Promise.resolve(null) : fetchChunked('USD'),
    ]);
    const byId = new Map(local.map((p) => [p.id, p]));
    const usdById = new Map((usd ?? local).map((p) => [p.id, p.price]));
    return saved.map((s) => {
      const nowUsd = usdById.get(s.productId);
      return {
        productId: s.productId,
        savedAt: s.createdAt,
        priceUsdAtAdd: s.priceUsdAtAdd,
        product: byId.get(s.productId) ?? null,
        dropPercent:
          nowUsd !== undefined && nowUsd < s.priceUsdAtAdd
            ? Math.round((1 - nowUsd / s.priceUsdAtAdd) * 100)
            : 0,
      };
    });
  }

  @Get('ids')
  async ids(@CurrentUser() user: AuthUser) {
    return (await this.items.find({ userId: user.sub }).select({ productId: 1 }).lean()).map(
      (s) => s.productId,
    );
  }

  /** The price is read from the catalog, not trusted from the client. */
  @Post()
  @HttpCode(204)
  async add(@CurrentUser() user: AuthUser, @Body() dto: AddDto) {
    const [product] = await this.clients.products([dto.productId]);
    if (!product) throw new NotFoundException('Product not found');
    await this.items.updateOne(
      { userId: user.sub, productId: dto.productId },
      { $setOnInsert: { priceUsdAtAdd: product.price } },
      { upsert: true },
    );
  }

  @Delete(':productId')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('productId') productId: string) {
    await this.items.deleteOne({ userId: user.sub, productId });
  }
}
