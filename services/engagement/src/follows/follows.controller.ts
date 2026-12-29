import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, type AuthUser } from '@arcedia/service-kit';
import { FollowsService } from './follows.service.js';

@ApiTags('follows')
@Controller('follows')
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  @ApiBearerAuth()
  @Get('mine')
  @ApiOperation({ summary: 'Lists stores the current user follows for new release alerts' })
  mine(@CurrentUser() user: AuthUser) {
    return this.follows.mine(user.sub);
  }

  @Public()
  @Get('stores/:storeId')
  @ApiOperation({ summary: 'Returns follower count and whether the viewer follows this creator' })
  status(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() user?: AuthUser) {
    return this.follows.status(storeId, user?.sub);
  }

  @ApiBearerAuth()
  @Post('stores/:storeId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Follows a creator store to receive new release alerts (BIZ-14)' })
  follow(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() user: AuthUser) {
    return this.follows.follow(user.sub, storeId);
  }

  @ApiBearerAuth()
  @Delete('stores/:storeId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Unfollows a creator store' })
  unfollow(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() user: AuthUser) {
    return this.follows.unfollow(user.sub, storeId);
  }
}
