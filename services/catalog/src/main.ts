import 'reflect-metadata';
import { startService } from '@arcedia/service-kit';
import { AppModule } from './app.module.js';
import { config } from './config.js';

export function startCatalog() {
  return startService(AppModule, {
    name: 'catalog',
    port: config().port,
    title: 'Catalog service',
    description:
      'Products with variants, Atlas Search (typo-tolerant search and autocomplete), faceted ' +
      'filtering by type, engine, game and license, the approved-games rule for mods, ' +
      'seller product management, moderation, and stock reservations for checkout (MongoDB transactions).',
  });
}

if (import.meta.url === `file://${process.argv[1]}`) await startCatalog();
