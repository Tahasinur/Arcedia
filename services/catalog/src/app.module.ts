import { Inject, Module, OnModuleInit } from '@nestjs/common';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import {
  AuthModule,
  EventBus,
  EventBusModule,
  HealthModule,
  HealthRegistry,
  loggingModule,
} from '@arcedia/service-kit';
import { CONFIG, type CatalogConfig } from './config.js';
import { ConfigModule } from './config.module.js';
import { CurrencyController } from './currency/currency.controller.js';
import { RatesService } from './currency/rates.service.js';
import { Product, ProductSchema } from './products/product.schema.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';
import { SeedService } from './seed/seed.service.js';
import { Reservation, ReservationSchema } from './stock/reservation.schema.js';
import { StockService } from './stock/stock.service.js';
import { StoreView, StoreViewSchema } from './stores/store.schema.js';
import { StoresProjection } from './stores/stores.service.js';
import { TrustSafetyController } from './trust/trust.controller.js';
import {
  BlockedFileHash,
  BlockedFileHashSchema,
  DmcaClaim,
  DmcaClaimSchema,
  ModerationReport,
  ModerationReportSchema,
} from './trust/trust.schema.js';
import { TrustSafetyService } from './trust/trust.service.js';
import { UploadsController } from './uploads/uploads.controller.js';

@Module({
  imports: [
    loggingModule('catalog'),
    ConfigModule,
    HealthModule,
    MongooseModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (cfg: CatalogConfig) => ({ uri: cfg.mongoUri, dbName: cfg.mongoDb }),
    }),
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: StoreView.name, schema: StoreViewSchema },
      { name: Reservation.name, schema: ReservationSchema },
      { name: ModerationReport.name, schema: ModerationReportSchema },
      { name: DmcaClaim.name, schema: DmcaClaimSchema },
      { name: BlockedFileHash.name, schema: BlockedFileHashSchema },
    ]),
    EventBusModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (cfg: CatalogConfig) => ({
        service: 'catalog',
        redisUrl: cfg.redisUrl,
        consume: cfg.consumeEvents,
      }),
    }),
    AuthModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (cfg: CatalogConfig) => ({
        jwksUrl: cfg.jwksUrl,
        internalKey: cfg.internalKey,
      }),
    }),
  ],
  controllers: [ProductsController, CurrencyController, UploadsController, TrustSafetyController],
  providers: [
    ProductsService,
    RatesService,
    StockService,
    StoresProjection,
    TrustSafetyService,
    SeedService,
  ],
})
export class AppModule implements OnModuleInit {
  constructor(
    @Inject(getConnectionToken()) private readonly connection: Connection,
    private readonly health: HealthRegistry,
    private readonly bus: EventBus,
    private readonly products: ProductsService,
  ) {}

  onModuleInit() {
    this.health.add('mongodb', () => this.connection.db!.admin().ping());
    this.bus.on('review.created', ({ data }) =>
      this.products.applyRating(data.productId, data.rating),
    );
  }
}
