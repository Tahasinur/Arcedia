import { Module } from '@nestjs/common';
import { AuthModule, EventBusModule, HealthModule, loggingModule } from '@arcedia/service-kit';
import { CartController } from './cart/cart.controller.js';
import { CartService } from './cart/cart.service.js';
import { CheckoutController } from './checkout/checkout.controller.js';
import { CheckoutService } from './checkout/checkout.service.js';
import { CatalogClient } from './clients/catalog.client.js';
import { CONFIG, type OrdersConfig } from './config.js';
import { ConfigModule } from './config.module.js';
import { CouponsController } from './coupons/coupons.controller.js';
import { CouponsService } from './coupons/coupons.service.js';
import { DatabaseModule } from './db/database.module.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { OrderSaga } from './saga/order-saga.js';
import { SeedService } from './seed/seed.service.js';

@Module({
  imports: [
    loggingModule('orders'),
    ConfigModule,
    HealthModule,
    EventBusModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (c: OrdersConfig) => ({
        service: 'orders',
        redisUrl: c.redisUrl,
        consume: c.consumeEvents,
      }),
    }),
    AuthModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (c: OrdersConfig) => ({
        jwksUrl: c.jwksUrl,
        internalKey: c.internalKey,
      }),
    }),
    DatabaseModule,
  ],
  controllers: [CartController, CheckoutController, CouponsController, OrdersController],
  providers: [
    CartService,
    CheckoutService,
    CouponsService,
    OrdersService,
    CatalogClient,
    OrderSaga,
    SeedService,
  ],
})
export class AppModule {}
