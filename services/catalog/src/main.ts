import 'reflect-metadata';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await startCatalog();
