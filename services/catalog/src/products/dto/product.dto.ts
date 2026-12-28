import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AI_USES,
  APPROVED_GAMES,
  CURRENCIES,
  ENGINES,
  LICENSES,
  LISTING_TYPES,
  type AiUse,
  type Currency,
  type Engine,
  type License,
  type ListingDetails,
  type ListingType,
} from '@arcedia/contracts';
import { CATEGORIES } from '@arcedia/demo-data';

/** A web address, or one of the covers served by the web app. */
const IMAGE = /^(https:\/\/[^\s"'<>]+|\/listings\/[a-z0-9-]+\.webp)$/;

export class PriceDto {
  @ApiProperty({ example: 1900, description: 'Minor units (cents)' })
  @IsInt()
  @Min(100)
  amount: number;

  @ApiProperty({ enum: CURRENCIES })
  @IsIn(CURRENCIES)
  currency: Currency;
}

export class OptionDto {
  @ApiProperty({ example: 'size' })
  @IsString()
  @Length(1, 30)
  name: string;

  @ApiProperty({ example: ['S', 'M', 'L'] })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  values: string[];
}

export class VariantDto {
  @ApiPropertyOptional({ description: 'Generated when omitted' })
  @IsOptional()
  @IsString()
  @Length(2, 60)
  @Matches(/^[A-Za-z0-9-]+$/, { message: 'SKU may only contain letters, digits and hyphens' })
  sku?: string;

  @ApiProperty({ example: { size: 'M' } })
  @IsObject()
  options: Record<string, string>;

  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(0)
  @Max(100000)
  stock: number;
}

export class DetailsDto implements ListingDetails {
  @ApiProperty({ enum: LICENSES })
  @IsIn(LICENSES)
  license: License;

  @ApiProperty({ enum: ENGINES, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ENGINES.length)
  @ArrayUnique()
  @IsIn(ENGINES, { each: true })
  engines: Engine[];

  @ApiProperty({ example: ['PNG', 'WAV'], description: 'File formats the buyer receives' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @Matches(/^[A-Za-z0-9]{1,14}$/, { each: true })
  formats: string[];

  @ApiProperty({ enum: AI_USES })
  @IsIn(AI_USES)
  aiUse: AiUse;

  @ApiPropertyOptional({ enum: APPROVED_GAMES.map((g) => g.slug), description: 'Mods only' })
  @IsOptional()
  @IsString()
  game: string | null = null;

  @ApiPropertyOptional({ description: 'Commissions only' })
  @IsOptional()
  @IsInt()
  deliveryDays: number | null = null;

  @ApiPropertyOptional({ description: 'Rounds of changes in the price, commissions only' })
  @IsOptional()
  @IsInt()
  revisions: number | null = null;
}

export class CreateProductDto {
  @ApiProperty({ example: 'Mossy Ruins Tileset' })
  @IsString()
  @Length(3, 140)
  title: string;

  @ApiProperty()
  @IsString()
  @MaxLength(5000)
  description: string;

  @ApiProperty({ enum: LISTING_TYPES })
  @IsIn(LISTING_TYPES)
  listingType: ListingType;

  @ApiProperty({ type: DetailsDto })
  @ValidateNested()
  @Type(() => DetailsDto)
  details: DetailsDto;

  @ApiProperty({ description: 'The seller states that they made this work and may sell it' })
  @Equals(true, { message: 'Confirm that you made this work and have the right to sell it' })
  ownWork: boolean;

  @ApiProperty({ enum: CATEGORIES.map((c) => c.slug) })
  @IsIn(CATEGORIES.map((c) => c.slug))
  category: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  subcategory?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @IsString({ each: true })
  tags?: string[];

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @Matches(IMAGE, { each: true, message: 'Images must be https addresses' })
  images: string[];

  @ApiProperty({ type: PriceDto })
  @ValidateNested()
  @Type(() => PriceDto)
  price: PriceDto;

  @ApiPropertyOptional({ type: PriceDto, description: 'Previous price to show a discount' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PriceDto)
  compareAt?: PriceDto;

  @ApiPropertyOptional({ type: [OptionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => OptionDto)
  options?: OptionDto[];

  @ApiProperty({ type: [VariantDto] })
  @ValidateNested({ each: true })
  @Type(() => VariantDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  variants: VariantDto[];

  @ApiPropertyOptional({ enum: ['draft', 'active'] })
  @IsOptional()
  @IsIn(['draft', 'active'])
  status?: 'draft' | 'active';
}

export class UpdateProductDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 140) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(5000) description?: string;

  @ApiPropertyOptional({ type: DetailsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DetailsDto)
  details?: DetailsDto;

  @ApiPropertyOptional() @IsOptional() @IsIn(CATEGORIES.map((c) => c.slug)) category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() subcategory?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @Matches(IMAGE, { each: true, message: 'Images must be https addresses' })
  images?: string[];

  @ApiPropertyOptional({ type: PriceDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PriceDto)
  price?: PriceDto;

  @ApiPropertyOptional({ type: PriceDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => PriceDto)
  compareAt?: PriceDto | null;

  @ApiPropertyOptional({ type: [OptionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => OptionDto)
  options?: OptionDto[];

  @ApiPropertyOptional({ type: [VariantDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VariantDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  variants?: VariantDto[];

  @ApiPropertyOptional({ enum: ['draft', 'active', 'archived'] })
  @IsOptional()
  @IsIn(['draft', 'active', 'archived'])
  status?: 'draft' | 'active' | 'archived';
}

export class QuoteItemDto {
  @ApiProperty() @IsString() productId: string;
  @ApiProperty() @IsString() sku: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100) quantity: number;
}

export class QuoteDto {
  @ApiProperty({ type: [QuoteItemDto] })
  @ValidateNested({ each: true })
  @Type(() => QuoteItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items: QuoteItemDto[];
}
