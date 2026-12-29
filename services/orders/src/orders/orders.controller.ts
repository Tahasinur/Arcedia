import {
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Internal, Roles, type AuthUser } from '@arcedia/service-kit';
import {
  ORDER_STATUSES,
  SELLER_ORDER_STATUSES,
  type OrderStatus,
  type SellerOrderStatus,
} from '../db/schema.js';
import { OrdersService } from './orders.service.js';

@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('orders')
  mine(@CurrentUser() user: AuthUser) {
    return this.orders.mine(user.sub);
  }

  @Get('orders/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.orders.detail(id, user);
  }

  @Get('orders/:id/invoice.pdf')
  async invoicePdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const { filename, pdf } = await this.orders.invoicePdf(id, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.orders.cancelByBuyer(id, user);
  }

  // ----- seller -----

  @Roles('seller')
  @Get('seller/orders')
  @ApiQuery({ name: 'status', enum: SELLER_ORDER_STATUSES, required: false })
  sellerOrders(@CurrentUser() user: AuthUser, @Query('status') status?: SellerOrderStatus) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.orders.sellerList(user.storeId, status);
  }

  @Roles('seller')
  @Get('seller/sales')
  sales(@CurrentUser() user: AuthUser) {
    if (!user.storeId) throw new ForbiddenException('Open a store first');
    return this.orders.sellerSales(user.storeId);
  }

  // ----- admin -----

  @Roles('admin')
  @Get('admin/orders')
  @ApiQuery({ name: 'status', enum: ORDER_STATUSES, required: false })
  adminList(@Query('status') status?: OrderStatus) {
    return this.orders.adminList(status);
  }

  @Roles('admin')
  @Get('admin/orders/stats')
  adminStats() {
    return this.orders.adminStats();
  }

  // ----- service to service -----

  @Internal()
  @Get('internal/orders/:id')
  internal(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.internal(id);
  }

  @Internal()
  @Get('internal/purchases')
  async purchased(@Query('buyerId') buyerId: string, @Query('productId') productId: string) {
    return { purchased: await this.orders.hasPurchased(buyerId, productId) };
  }
}
