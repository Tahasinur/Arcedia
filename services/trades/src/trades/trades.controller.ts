import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';
import { CurrentUser, Public, type AuthUser } from '@arcedia/service-kit';
import { TradesService } from './trades.service.js';

class NoteDto {
  @ApiProperty() @IsString() @Length(1, 2000) message: string;
}

class ApproveDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 2000) message?: string;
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
    @Body() dto: ApproveDto,
  ) {
    return this.trades.act(id, user, 'approve', dto.message);
  }
}
