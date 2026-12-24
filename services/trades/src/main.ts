import 'reflect-metadata';
import { startService } from '@arcedia/service-kit';
import { AppModule } from './app.module.js';
import { config } from './config.js';

export function startTrades() {
  return startService(AppModule, {
    name: 'trades',
    port: config().port,
    title: 'Trades service',
    description:
      'SafeTrade: the state of every trade, its deadlines and timeline, and disputes with a ' +
      'creator response and an admin decision. It decides; payments moves the money.',
  });
}

if (import.meta.url === `file://${process.argv[1]}`) await startTrades();
