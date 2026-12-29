import 'reflect-metadata';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startService } from '@arcedia/service-kit';
import { AppModule } from './app.module.js';
import { config } from './config.js';

export function startOrders() {
  return startService(AppModule, {
    name: 'orders',
    port: config().port,
    title: 'Orders service',
    description:
      'Guest and account carts (merged at sign-in), checkout, orders split into ' +
      'one seller order per line with commission, and the order saga (stock, payment, trades, ' +
      'refunds). Events go out through a transactional outbox.',
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await startOrders();
