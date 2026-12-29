import { Global, Module } from '@nestjs/common';
import { config, CONFIG } from './config.js';
import { KeysService } from './keys/keys.service.js';

@Global()
@Module({
  providers: [{ provide: CONFIG, useFactory: config }, KeysService],
  exports: [CONFIG, KeysService],
})
export class ConfigModule {}
