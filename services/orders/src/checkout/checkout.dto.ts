import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CURRENCIES, MAX_BRIEF_LENGTH, type Currency, type Delivery } from '@arcedia/contracts';

export class DeliveryDto implements Delivery {
  @ApiProperty({ example: 'maya@example.com' }) @IsEmail() @MaxLength(254) email: string;

  @ApiPropertyOptional({ description: 'What to make. Required when the cart has a commission' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsString()
  @MaxLength(MAX_BRIEF_LENGTH)
  brief?: string;
}

export class CheckoutQuoteDto {
  @ApiProperty({ enum: CURRENCIES }) @IsIn(CURRENCIES) currency: Currency;

  @ApiPropertyOptional({ example: 'LAUNCH20' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsString()
  @MaxLength(32)
  couponCode?: string;

  @ApiPropertyOptional({ example: 'BD', description: 'Optional ISO-3166 country for regional VAT' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @IsString()
  @MaxLength(2)
  country?: string;
}

export class CheckoutDto extends CheckoutQuoteDto {
  @ApiProperty({ type: DeliveryDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => DeliveryDto)
  delivery: DeliveryDto;
}
