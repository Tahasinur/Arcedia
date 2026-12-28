import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventBus } from '@arcedia/service-kit';
import { OrdersService } from '../orders/orders.service.js';

/**
 * Orders' side of the saga: reacts to stock, payment, trade and refund events.
 * Every transition is idempotent (it checks the current status inside a transaction).
 */
@Injectable()
export class OrderSaga implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderSaga.name);
  private sweeper?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    private readonly bus: EventBus,
    private readonly orders: OrdersService,
  ) {}

  onModuleInit() {
    this.bus.on('stock.rejected', ({ data }) =>
      this.orders.cancel(data.orderId, `out_of_stock${data.sku ? `:${data.sku}` : ''}`),
    );
    this.bus.on('payment.succeeded', ({ data }) => this.orders.markPaid(data.orderId));
    for (const type of [
      'trade.funded',
      'trade.delivered',
      'trade.changes_requested',
      'trade.disputed',
      'trade.completed',
    ] as const)
      this.bus.on(type, ({ data }) => this.orders.followTrade(data));
    this.bus.on('refund.succeeded', ({ data }) =>
      this.orders.applyRefund(data.sellerOrderId, data.refundedTotal),
    );
    this.sweeper = setInterval(() => {
      if (this.sweeping) return;
      this.sweeping = true;
      void this.orders
        .cancelExpired()
        .then((n) => {
          if (n) this.logger.log(`cancelled ${n} unpaid order(s)`);
        })
        .catch((error) => this.logger.error(`expiry sweep failed: ${String(error)}`))
        .finally(() => {
          this.sweeping = false;
        });
    }, 60_000);
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
  }
}
