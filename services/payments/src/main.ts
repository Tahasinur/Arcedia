import 'reflect-metadata';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startService } from '@arcedia/service-kit';
import { AppModule } from './app.module.js';
import { config } from './config.js';

export function startPayments() {
  return startService(AppModule, {
    name: 'payments',
    port: config().port,
    rawBody: true, // Stripe webhook signatures are computed over the raw body
    title: 'Payments service',
    description:
      'Stripe PaymentIntents with Connect (separate charges and transfers) or a simulated processor ' +
      "with Stripe's test cards. Money is held until a trade is completed, then paid out once; refunds " +
      'come from cancelled orders and refunded trades.',
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await startPayments();
