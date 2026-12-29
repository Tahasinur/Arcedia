import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CURRENCIES,
  ENGINES,
  LICENSES,
  LISTING_TYPES,
  type Currency,
  type Engine,
  type License,
  type ListingType,
} from '@arcedia/contracts';

export const SORTS = [
  'relevance',
  'newest',
  'price_asc',
  'price_desc',
  'rating',
  'bestselling',
] as const;
export type Sort = (typeof SORTS)[number];

const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1';

export class ProductQueryDto {
  @ApiPropertyOptional({ description: 'Full-text search (typo tolerant with Atlas Search)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ example: 'art-2d' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ example: 'tilesets' })
  @IsOptional()
  @IsString()
  subcategory?: string;

  @ApiPropertyOptional({ description: 'Store slug' })
  @IsOptional()
  @IsString()
  store?: string;

  @ApiPropertyOptional({ enum: LISTING_TYPES })
  @IsOptional()
  @IsIn(LISTING_TYPES)
  type?: ListingType;

  @ApiPropertyOptional({ enum: ENGINES, description: 'Also returns work that fits any engine' })
  @IsOptional()
  @IsIn(ENGINES)
  engine?: Engine;

  @ApiPropertyOptional({ description: 'Approved game, for mods' })
  @IsOptional()
  @IsString()
  game?: string;

  @ApiPropertyOptional({ enum: LICENSES })
  @IsOptional()
  @IsIn(LICENSES)
  license?: License;

  @ApiPropertyOptional({ description: 'Average rating of at least this many stars' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowInfinity: false, allowNaN: false })
  @Min(1)
  @Max(5)
  minRating?: number;

  @ApiPropertyOptional({ description: 'In the requested currency, major units' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowInfinity: false, allowNaN: false })
  @Min(0)
  @Max(1_000_000_000)
  minPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowInfinity: false, allowNaN: false })
  @Min(0)
  @Max(1_000_000_000)
  maxPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  inStock?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  onSale?: boolean;

  @ApiPropertyOptional({ enum: SORTS, default: 'relevance' })
  @IsOptional()
  @IsIn(SORTS)
  sort?: Sort;

  @ApiPropertyOptional({ enum: CURRENCIES, default: 'USD' })
  @IsOptional()
  @IsIn(CURRENCIES)
  currency?: Currency;

  @ApiPropertyOptional({ default: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  page?: number;

  @ApiPropertyOptional({ default: 24, maximum: 48 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  limit?: number;
}
