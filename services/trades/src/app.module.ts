import { Module } from '@nestjs/common';
import { AuthModule, EventBusModule, HealthModule, loggingModule } from '@arcedia/service-kit';
import { OrdersClient } from './clients/orders.client.js';
import { CONFIG, type TradesConfig } from './config.js';
import { ConfigModule } from './config.module.js';
import { DatabaseModule } from './db/database.module.js';
import { DisputesController } from './disputes/disputes.controller.js';
import { DisputesService } from './disputes/disputes.service.js';
import { SeedService } from './seed/seed.service.js';
import { TradesController } from './trades/trades.controller.js';
import { TradesSaga } from './trades/trades.saga.js';
import { TradesService } from './trades/trades.service.js';

@Module({
  imports: [
    loggingModule('trades'),
    ConfigModule,
    HealthModule,
    EventBusModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (c: TradesConfig) => ({
        service: 'trades',
        redisUrl: c.redisUrl,
        consume: c.consumeEvents,
      }),
    }),
    AuthModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (c: TradesConfig) => ({
        jwksUrl: c.jwksUrl,
        internalKey: c.internalKey,
      }),
    }),
    DatabaseModule,
  ],
  controllers: [TradesController, DisputesController],
  providers: [OrdersClient, TradesService, DisputesService, TradesSaga, SeedService],
})
export class AppModule {}
