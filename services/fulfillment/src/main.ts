import 'reflect-metadata';
import { startService } from '@arcedia/service-kit';
import { AppModule } from './app.module.js';
import { config } from './config.js';

export function startFulfillment() {
  return startService(AppModule, {
    name: 'fulfillment',
    port: config().port,
    title: 'Fulfillment service',
    description:
      'Digital deliveries (simulated for now) with public tracking, and ' +
      'public tracking, and returns/disputes with seller response and admin mediation.',
  });
}

if (import.meta.url === `file://${process.argv[1]}`) await startFulfillment();
