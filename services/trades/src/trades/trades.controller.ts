import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Public, type AuthUser } from '@arcedia/service-kit';
import { TradesService } from './trades.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class NoteDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 2000) message: string;
}

class OptionalNoteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  message?: string;
}

class ExtendRequestDto {
  @ApiProperty({ example: 3 }) @IsInt() @Min(1) @Max(30) days: number;
  @ApiProperty({ example: 'Adding extra lighting passes' })
  @Transform(trim)
  @IsString()
  @Length(3, 1000)
  reason: string;
}

class ExtendRespondDto {
  @ApiProperty() @IsBoolean() accept: boolean;
}

class MilestoneInputDto {
  @ApiProperty({ example: 'Rough sketch' })
  @Transform(trim)
  @IsString()
  @Length(1, 80)
  title: string;
  @ApiPropertyOptional({ enum: ['pending', 'submitted', 'approved'] })
  @IsOptional()
  @IsIn(['pending', 'submitted', 'approved'])
  status?: 'pending' | 'submitted' | 'approved';
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 300) note?: string;
}

class SaveMilestonesDto {
  @ApiProperty({ type: [MilestoneInputDto] })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => MilestoneInputDto)
  milestones: MilestoneInputDto[];
}

class TipDto {
  @ApiProperty({ example: 500, description: 'Tip amount in minor units (e.g. 500 = $5.00)' })
  @IsInt()
  @Min(100)
  @Max(100_000_000)
  amount: number;
}

@ApiTags('trades')
@Controller('trades')
export class TradesController {
  constructor(private readonly trades: TradesService) {}

  @Public()
  @Get('track/:reference')
  @ApiOperation({ summary: 'Public status of a trade, without personal data' })
  track(@Param('reference') reference: string) {
    return this.trades.track(reference);
  }

  @Public()
  @Get('stores/:storeId/queue')
  @ApiOperation({ summary: 'Public live commission slot availability for a creator store' })
  queue(@Param('storeId', ParseUUIDPipe) storeId: string, @Query('maxSlots') maxSlots?: string) {
    return this.trades.storeQueue(storeId, maxSlots ? Number(maxSlots) : 4);
  }

  @ApiBearerAuth()
  @Get()
  @ApiQuery({ name: 'as', enum: ['buyer', 'seller'], required: false })
  list(@CurrentUser() user: AuthUser, @Query('as') as?: string) {
    return this.trades.list(user, as === 'seller' ? 'seller' : 'buyer');
  }

  @ApiBearerAuth()
  @Get('orders/:orderId')
  forOrder(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() user: AuthUser) {
    return this.trades.forOrder(orderId, user);
  }

  @ApiBearerAuth()
  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.trades.detail(id, user);
  }

  @ApiBearerAuth()
  @Post(':id/accept')
  @HttpCode(200)
  @ApiOperation({ summary: 'Creator: accept a pending commission brief and start the timer' })
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: OptionalNoteDto,
  ) {
    return this.trades.act(id, user, 'accept_commission', dto.message);
  }

  @ApiBearerAuth()
  @Post(':id/decline')
  @HttpCode(200)
  @ApiOperation({ summary: 'Creator: decline a pending commission brief and refund the buyer' })
  decline(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: NoteDto,
  ) {
    return this.trades.act(id, user, 'decline_commission', dto.message);
  }

  @ApiBearerAuth()
  @Post(':id/deliver')
  @HttpCode(200)
  @ApiOperation({ summary: 'Creator: the work is ready, start the review' })
  deliver(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: NoteDto,
  ) {
    return this.trades.act(id, user, 'deliver', dto.message);
  }

  @ApiBearerAuth()
  @Post(':id/request-changes')
  @HttpCode(200)
  @ApiOperation({ summary: 'Buyer: use one of the changes included in the price' })
  requestChanges(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: NoteDto,
  ) {
    return this.trades.act(id, user, 'request_changes', dto.message);
  }

  @ApiBearerAuth()
  @Post(':id/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Buyer: accept the work and pay the creator' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: OptionalNoteDto,
  ) {
    return this.trades.act(id, user, 'approve', dto.message);
  }

  @ApiBearerAuth()
  @Post(':id/extend-request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Creator: propose a mutually agreed deadline extension' })
  extendRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ExtendRequestDto,
  ) {
    return this.trades.requestExtension(id, user, dto.days, dto.reason);
  }

  @ApiBearerAuth()
  @Post(':id/extend-respond')
  @HttpCode(200)
  @ApiOperation({ summary: 'Buyer: accept or decline a deadline extension' })
  extendRespond(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ExtendRespondDto,
  ) {
    return this.trades.respondExtension(id, user, dto.accept);
  }

  @ApiBearerAuth()
  @Post(':id/cancel-request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Buyer or Creator: propose a mutual cancellation with full refund' })
  cancelRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: NoteDto,
  ) {
    return this.trades.requestCancel(id, user, dto.message);
  }

  @ApiBearerAuth()
  @Post(':id/cancel-accept')
  @HttpCode(200)
  @ApiOperation({ summary: 'Counterparty: confirm mutual cancellation and trigger refund' })
  cancelAccept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.trades.acceptCancel(id, user);
  }

  @ApiBearerAuth()
  @Post(':id/milestones')
  @HttpCode(200)
  @ApiOperation({ summary: 'Creator: set or update commission milestones' })
  milestones(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveMilestonesDto,
  ) {
    return this.trades.saveMilestones(id, user, dto.milestones);
  }

  @ApiBearerAuth()
  @Post(':id/milestones/:index/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Buyer: approve a commission milestone checkpoint' })
  approveMilestone(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('index', ParseIntPipe) index: number,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trades.approveMilestone(id, user, index);
  }

  @ApiBearerAuth()
  @Post(':id/tip')
  @HttpCode(200)
  @ApiOperation({ summary: 'Buyer: leave a post-approval creator tip on a completed trade' })
  tip(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() dto: TipDto) {
    return this.trades.addTip(id, user, dto.amount);
  }
}
