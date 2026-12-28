import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventBus } from '@arcedia/service-kit';
import { PaymentsService } from './payments.service.js';

/** Payments never decides who gets the money: it follows orders and trades. */
@Injectable()
export class PaymentsSaga implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsSaga.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    private readonly bus: EventBus,
    private readonly payments: PaymentsService,
  ) {}

  onModuleInit() {
    this.bus.on('order.cancelled', ({ data }) => this.payments.onOrderCancelled(data.orderId));
    this.bus.on('trade.completed', ({ data }) => this.payments.onTradeCompleted(data));
    this.bus.on('trade.refund_due', ({ data }) => this.payments.onRefundDue(data));
    this.timer = setInterval(() => {
      if (this.sweeping) return;
      this.sweeping = true;
      void this.payments
        .finishInterrupted()
        .catch((error) => this.logger.error(`recovery failed: ${String(error)}`))
        .finally(() => {
          this.sweeping = false;
        });
    }, 30_000);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
