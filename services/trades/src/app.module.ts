import { Module } from '@nestjs/common';
import { AuthModule, EventBusModule, HealthModule, loggingModule } from '@arcedia/service-kit';
import { OrdersClient } from './clients/orders.client.js';
import { config } from './config.js';
import { ConfigModule } from './config.module.js';
import { DatabaseModule } from './db/database.module.js';
import { DisputesController } from './disputes/disputes.controller.js';
import { DisputesService } from './disputes/disputes.service.js';
import { SeedService } from './seed/seed.service.js';
import { TradesController } from './trades/trades.controller.js';
import { TradesSaga } from './trades/trades.saga.js';
import { TradesService } from './trades/trades.service.js';

const settings = config();

@Module({
  imports: [
    loggingModule('trades'),
    ConfigModule,
    HealthModule,
    EventBusModule.forRoot({
      service: 'trades',
      redisUrl: settings.redisUrl,
      consume: settings.consumeEvents,
    }),
    AuthModule.forRoot({ jwksUrl: settings.jwksUrl, internalKey: settings.internalKey }),
    DatabaseModule,
  ],
  controllers: [TradesController, DisputesController],
  providers: [OrdersClient, TradesService, DisputesService, TradesSaga, SeedService],
})
export class AppModule {}
