import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { CurrentUser, Roles, type AuthUser } from '@arcedia/service-kit';
import {
  PAYOUT_METHODS,
  TAX_FORM_TYPES,
  type PayoutMethod,
  type TaxFormType,
} from '../db/schema.js';
import { BDT_CHANNELS, type BdtChannel } from '../providers/sslcommerz.provider.js';
import { PaymentsService } from './payments.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class StartPaymentDto {
  @ApiProperty() @IsUUID() orderId: string;
}

class InitBdtPaymentDto {
  @ApiProperty() @IsUUID() orderId: string;
  @ApiProperty({ enum: BDT_CHANNELS }) @IsIn(BDT_CHANNELS) channel: BdtChannel;
}

class ConfirmBdtSandboxDto {
  @ApiProperty({ enum: BDT_CHANNELS }) @IsIn(BDT_CHANNELS) channel: BdtChannel;
  @ApiProperty({ example: '0170' }) @IsOptional() @Matches(/^\d{4,15}$/) phone?: string;
}

class PayoutProfileDto {
  @ApiProperty({ enum: PAYOUT_METHODS }) @IsIn(PAYOUT_METHODS) payoutMethod: PayoutMethod;
  @ApiProperty({ example: 'creator@payoneer.com or 017XXXXXXXX' })
  @Transform(trim)
  @IsString()
  @Length(4, 160)
  payoutDestination: string;
  @ApiProperty({ example: 'BD' }) @Transform(trim) @Matches(/^[A-Za-z]{2}$/) country: string;
  @ApiProperty({ enum: TAX_FORM_TYPES }) @IsIn(TAX_FORM_TYPES) taxFormType: TaxFormType;
  @ApiProperty({ example: '1234' })
  @Transform(trim)
  @Matches(/^[A-Za-z0-9]{4,8}$/)
  taxIdLast4: string;
}

class ReviewKycDto {
  @ApiProperty({ enum: ['verified', 'rejected'] })
  @IsIn(['verified', 'rejected'])
  status: 'verified' | 'rejected';
}

class MockCardDto {
  @ApiProperty({ example: '4242 4242 4242 4242' }) @Matches(/^[0-9 ]{13,23}$/) number: string;
  @ApiProperty({ example: 12 }) @IsInt() @Min(1) @Max(12) expMonth: number;
  @ApiProperty({ example: 2030 }) @IsInt() @Min(20) @Max(2100) expYear: number;
  @ApiProperty({ example: '123' }) @Matches(/^\d{3,4}$/) cvc: string;
}

@ApiTags('payments')
@ApiBearerAuth()
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('payments/intents')
  @ApiOperation({
    summary: 'Creates or resumes the payment of an order (Stripe client secret or simulated)',
  })
  start(@Body() dto: StartPaymentDto, @CurrentUser() user: AuthUser) {
    return this.payments.startPayment(dto.orderId, user);
  }

  @Get('payments/orders/:orderId')
  status(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() user: AuthUser) {
    return this.payments.status(orderId, user);
  }

  @Post('payments/:id/confirm-test')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Simulated processor only. Test cards: 4242… succeeds, 4000 0000 0000 0002 declined, 4000 0000 0000 9995 insufficient funds',
  })
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() card: MockCardDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.confirmMock(id, user, card);
  }

  @Post('payments/bdt/init')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Initiates a Bangladesh BDT payment via SSLCommerz (bKash, Nagad, Rocket, local card)',
  })
  initBdt(@Body() dto: InitBdtPaymentDto, @CurrentUser() user: AuthUser) {
    return this.payments.initBdtPayment(dto.orderId, dto.channel, user);
  }

  @Post('payments/:id/confirm-bdt-sandbox')
  @HttpCode(200)
  @ApiOperation({ summary: 'Completes a BDT SSLCommerz/bKash sandbox payment in test/demo mode' })
  confirmBdtSandbox(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmBdtSandboxDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.confirmBdtSandbox(id, user, dto.channel, dto.phone ?? '0170');
  }

  @Roles('seller')
  @Get('seller/payouts')
  payouts(@CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.payments.payouts(user.storeId);
  }

  @Roles('seller')
  @Put('seller/payouts/profile')
  @ApiOperation({
    summary: 'Saves cross-border payout rails (Payoneer/Wise/bKash) and KYC/W-8BEN/W-9 tax profile',
  })
  updateProfile(@Body() dto: PayoutProfileDto, @CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.payments.updatePayoutProfile(user.storeId, dto);
  }

  @Roles('seller')
  @Post('seller/payouts/onboarding')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Stripe Connect Express onboarding link (enabled directly in simulated mode)',
  })
  onboard(@CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.payments.onboard(user);
  }

  @Roles('admin')
  @Put('admin/payouts/:storeId/kyc')
  @ApiOperation({ summary: 'Admin KYC approval or rejection for a creator payout profile' })
  reviewKyc(@Param('storeId', ParseUUIDPipe) storeId: string, @Body() dto: ReviewKycDto) {
    return this.payments.reviewKyc(storeId, dto.status);
  }

  @Roles('admin')
  @Get('admin/payments')
  admin() {
    return this.payments.adminList();
  }
}
