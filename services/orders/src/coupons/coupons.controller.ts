import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsInt, IsISO8601, IsOptional, Matches, Max, Min } from 'class-validator';
import { CurrentUser, Roles, type AuthUser } from '@arcedia/service-kit';
import { CouponsService } from './coupons.service.js';

class CreateCouponDto {
  @ApiProperty({ example: 'LAUNCH20' })
  @Matches(/^[A-Za-z0-9_-]{3,32}$/)
  code: string;

  @ApiProperty({ enum: ['percent', 'fixed_usd'] })
  @IsIn(['percent', 'fixed_usd'])
  discountType: 'percent' | 'fixed_usd';

  @ApiProperty({ example: 20, description: 'Percent (1–90) or USD cents (100+)' })
  @IsInt()
  @Min(1)
  @Max(100_000)
  discountValue: number;

  @ApiPropertyOptional({ example: 500 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  minOrderUsd?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxUses?: number | null;

  @ApiPropertyOptional({ example: '2027-01-01T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  expiresAt?: string | null;
}

@ApiTags('coupons')
@ApiBearerAuth()
@Roles('seller')
@Controller('seller/coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Post()
  @ApiOperation({ summary: 'Creates a promotional coupon code for the creator store (BIZ-14)' })
  create(@Body() dto: CreateCouponDto, @CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.coupons.create(user.storeId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Lists store promo coupons' })
  list(@CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.coupons.listForStore(user.storeId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Deactivates a store promo coupon' })
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.coupons.deactivate(user.storeId, id);
  }
}
