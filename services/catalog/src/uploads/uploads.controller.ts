import {
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { v2 as cloudinary } from 'cloudinary';
import type { Model } from 'mongoose';
import { CurrentUser, Roles, type AuthUser } from '@arcedia/service-kit';
import { CONFIG, type CatalogConfig } from '../config.js';
import { StoreView } from '../stores/store.schema.js';

/**
 * Signed direct uploads: the browser sends images straight to Cloudinary with a signature
 * from us, so files never pass through (or overload) our servers.
 */
@ApiTags('uploads')
@ApiBearerAuth()
@Controller('seller/uploads')
export class UploadsController {
  private readonly credentials?: { cloudName: string; apiKey: string; apiSecret: string };

  constructor(
    @Inject(CONFIG) config: CatalogConfig,
    @InjectModel(StoreView.name) private readonly stores: Model<StoreView>,
  ) {
    const match = config.cloudinaryUrl?.match(/^cloudinary:\/\/(\d+):([^@]+)@(.+)$/);
    if (match) this.credentials = { apiKey: match[1], apiSecret: match[2], cloudName: match[3] };
  }

  @Roles('seller')
  @Post('signature')
  @HttpCode(200)
  @ApiOperation({ summary: 'Parameters for a signed Cloudinary upload' })
  async sign(@CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    const store = await this.stores.findById(user.storeId).lean();
    if (store?.suspended) throw new ForbiddenException('This store is suspended');
    if (!this.credentials) {
      throw new ServiceUnavailableException(
        'Image uploads are not configured; paste image URLs instead',
      );
    }
    const timestamp = Math.round(Date.now() / 1000);
    const folder = `arcedia/stores/${user.storeId}`;
    // Signed too, so the browser cannot upload other file types or keep a huge picture.
    const limits = {
      allowed_formats: 'jpg,png,webp,gif',
      transformation: 'c_limit,h_2400,w_2400',
    };
    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder, ...limits },
      this.credentials.apiSecret,
    );
    return {
      url: `https://api.cloudinary.com/v1_1/${this.credentials.cloudName}/image/upload`,
      apiKey: this.credentials.apiKey,
      timestamp,
      folder,
      ...limits,
      signature,
    };
  }
}
