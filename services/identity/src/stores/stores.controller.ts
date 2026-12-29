import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsHexColor,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { StoreSocialLinks } from '@arcedia/contracts';
import { CurrentUser, Public, Roles, type AuthUser } from '@arcedia/service-kit';
import type { RequestMeta } from '../audit/audit.service.js';
import { Meta } from '../request-meta.js';
import { StoresService } from './stores.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class OpenStoreDto {
  @ApiProperty({ example: 'Café de la Sierra' })
  @Transform(trim)
  @IsString()
  @Length(3, 60)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(0, 600)
  description?: string;

  @ApiPropertyOptional({ example: 'Santa Marta' })
  @IsOptional()
  @IsString()
  @Length(0, 80)
  city?: string;

  @ApiPropertyOptional({ example: '#6366f1' })
  @IsOptional()
  @IsHexColor()
  accentColor?: string;
}

class SocialLinksDto implements StoreSocialLinks {
  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(300)
  website?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(300)
  twitter?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(300)
  github?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(300)
  artstation?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(300)
  itch?: string;
}

class UpdateStoreDto extends OpenStoreDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(3, 60)
  declare name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  logoUrl?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  vacationMode?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pauseCommissions?: boolean;

  @ApiPropertyOptional({ minimum: 1, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  maxCommissionSlots?: number;

  @ApiPropertyOptional({ type: SocialLinksDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SocialLinksDto)
  socialLinks?: SocialLinksDto;
}

@ApiTags('stores')
@Controller('stores')
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @Public()
  @Get()
  list(@Query('search') search?: string, @Query('limit') limit?: string) {
    return this.stores.list(search, limit ? Number(limit) : undefined);
  }

  @ApiBearerAuth()
  @Post()
  open(@CurrentUser() user: AuthUser, @Body() dto: OpenStoreDto, @Meta() meta: RequestMeta) {
    return this.stores.open(user.sub, dto, meta);
  }

  @ApiBearerAuth()
  @Roles('seller')
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.stores.mine(user.sub);
  }

  @ApiBearerAuth()
  @Roles('seller')
  @Patch('mine')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateStoreDto) {
    return this.stores.update(user.sub, dto);
  }

  @Public()
  @Get(':slug')
  bySlug(@Param('slug') slug: string) {
    return this.stores.bySlug(slug);
  }
}
