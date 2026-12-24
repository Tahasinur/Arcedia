import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventBus } from '@arcedia/service-kit';
import { CONFIG, type TradesConfig } from '../config.js';
import { DisputesService } from '../disputes/disputes.service.js';
import { TradesService } from './trades.service.js';

/** Follows orders and payments, and runs the sweeper that applies expired deadlines. */
@Injectable()
export class TradesSaga implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TradesSaga.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    private readonly bus: EventBus,
    @Inject(CONFIG) private readonly config: TradesConfig,
    private readonly trades: TradesService,
    private readonly disputes: DisputesService,
  ) {}

  onModuleInit() {
    this.bus.on('order.placed', ({ data }) => this.trades.createForOrder(data.orderId));
    this.bus.on('order.paid', ({ data }) => this.trades.fundOrder(data.orderId));
    this.bus.on('order.cancelled', ({ data }) => this.trades.cancelOrder(data.orderId));
    this.bus.on('payout.released', ({ data }) => this.trades.settle(data.sellerOrderId, 'payout'));
    this.bus.on('refund.succeeded', ({ data }) => this.trades.settle(data.sellerOrderId, 'refund'));
    this.timer = setInterval(() => void this.sweep(), this.config.sweepSeconds * 1000);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    // One failing step must not stop the others: deadlines matter most, so they go first.
    for (const step of [
      () => this.trades.applyTimers(),
      () => this.disputes.escalateOverdue(),
      () => this.trades.remindPayments(),
      () => this.trades.checkUnpaid(),
    ])
      await step().catch((error) => this.logger.error(`sweep failed: ${String(error)}`));
    this.sweeping = false;
  }
}
