import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { CurrentUser, type AuthUser } from '@arcedia/service-kit';
import { ChatService } from './chat.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class StartDto {
  @ApiProperty() @IsString() storeId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() tradeId?: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 2000) text: string;
}

class MessageDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 2000) text: string;
}

@ApiTags('chat')
@ApiBearerAuth()
@Controller('conversations')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  start(@CurrentUser() user: AuthUser, @Body() dto: StartDto) {
    return this.chat.start(user, dto);
  }

  @Get()
  @ApiQuery({ name: 'as', enum: ['buyer', 'seller'], required: false })
  list(@CurrentUser() user: AuthUser, @Query('as') as?: string) {
    return this.chat.list(user, as === 'seller' ? 'seller' : 'buyer');
  }

  @Get(':id')
  @ApiQuery({
    name: 'before',
    required: false,
    description: 'ISO timestamp cursor for older messages',
  })
  history(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('before') before?: string,
  ) {
    return this.chat.history(id, user, before);
  }

  @Post(':id/messages')
  send(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: MessageDto) {
    return this.chat.send(id, user, dto.text);
  }
}
