import 'reflect-metadata';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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
    configure: (app) => {
      app.useBodyParser('json', { limit: '72mb' });
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await startTrades();
