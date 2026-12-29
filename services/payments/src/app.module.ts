import { Module } from '@nestjs/common';
import { AuthModule, EventBusModule, HealthModule, loggingModule } from '@arcedia/service-kit';
import { OrdersClient } from './clients/orders.client.js';
import { CONFIG, type PaymentsConfig } from './config.js';
import { ConfigModule } from './config.module.js';
import { DatabaseModule } from './db/database.module.js';
import { MethodsController } from './methods/methods.controller.js';
import { MethodsService } from './methods/methods.service.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentsSaga } from './payments/payments.saga.js';
import { PaymentsService } from './payments/payments.service.js';
import { MockProvider } from './providers/mock.provider.js';
import { PaymentProvider } from './providers/payment-provider.js';
import { SslCommerzProvider } from './providers/sslcommerz.provider.js';
import { StripeProvider } from './providers/stripe.provider.js';
import { SeedService } from './seed/seed.service.js';
import { SslCommerzWebhookController } from './webhooks/sslcommerz-webhook.controller.js';
import { StripeWebhookController } from './webhooks/stripe-webhook.controller.js';

@Module({
  imports: [
    loggingModule('payments'),
    ConfigModule,
    HealthModule,
    EventBusModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (c: PaymentsConfig) => ({
        service: 'payments',
        redisUrl: c.redisUrl,
        consume: c.consumeEvents,
      }),
    }),
    AuthModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (c: PaymentsConfig) => ({
        jwksUrl: c.jwksUrl,
        internalKey: c.internalKey,
      }),
    }),
    DatabaseModule,
  ],
  controllers: [
    PaymentsController,
    MethodsController,
    StripeWebhookController,
    SslCommerzWebhookController,
  ],
  providers: [
    {
      provide: PaymentProvider,
      inject: [CONFIG],
      useFactory: (c: PaymentsConfig) => {
        if (c.stripeSecretKey?.startsWith('sk_test_'))
          return new StripeProvider(c.stripeSecretKey, c.stripePublishableKey ?? null);
        // Never quietly pretend to charge: buyers would get real work for free.
        if (c.stripeSecretKey) throw new Error('STRIPE_SECRET_KEY must be a test key (sk_test_…)');
        if (!c.simulated)
          throw new Error('Set STRIPE_SECRET_KEY, or SIMULATED_PAYMENTS=true for a demo');
        return new MockProvider();
      },
    },
    SslCommerzProvider,
    PaymentsService,
    MethodsService,
    PaymentsSaga,
    OrdersClient,
    SeedService,
  ],
})
export class AppModule {}
