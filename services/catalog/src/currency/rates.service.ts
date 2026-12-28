import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { convert, priceFromUsd, type Currency } from '@arcedia/contracts';
import { CONFIG, type CatalogConfig } from '../config.js';

const REFRESH_MS = 12 * 3600 * 1000;

/**
 * USD→BDT rate from a free public API (open.er-api.com, no key), refreshed twice a day.
 * If the API is unreachable the configured fallback rate is used.
 */
@Injectable()
export class RatesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RatesService.name);
  private usdToBdt: number;
  private updatedAt = new Date();
  private source: 'live' | 'fallback' = 'fallback';
  private timer?: NodeJS.Timeout;

  constructor(@Inject(CONFIG) private readonly config: CatalogConfig) {
    this.usdToBdt = config.usdToBdt;
  }

  async onModuleInit() {
    if (!this.config.fetchRates) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async refresh() {
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`FX API returned HTTP ${res.status}`);
      const body = (await res.json()) as { result?: string; rates?: Record<string, number> };
      const bdt = body.rates?.BDT;
      if (body.result === 'success' && bdt && bdt > 50 && bdt < 500) {
        this.usdToBdt = Math.round(bdt * 100) / 100;
        this.updatedAt = new Date();
        this.source = 'live';
      }
    } catch (error) {
      this.logger.warn(`FX refresh failed, keeping ${this.usdToBdt}: ${String(error)}`);
    }
  }

  get rate() {
    return this.usdToBdt;
  }

  snapshot() {
    return {
      base: 'USD',
      rates: { USD: 1, BDT: this.usdToBdt },
      source: this.source,
      updatedAt: this.updatedAt,
    };
  }

  /** USD cents → minor units of `currency`. BDT prices are rounded to whole taka. */
  fromUsd(amountUsd: number, currency: Currency): number {
    return priceFromUsd(amountUsd, currency, this.usdToBdt);
  }

  toUsd(amount: number, currency: Currency): number {
    return convert(amount, currency, 'USD', this.usdToBdt);
  }
}
