import { DynamicModule, Global, Module, type InjectionToken } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AUTH_OPTIONS, JwtAuthGuard, type AuthOptions } from './jwt-auth.guard.js';

@Global()
@Module({})
export class AuthModule {
  static forRoot(options: AuthOptions): DynamicModule {
    return {
      module: AuthModule,
      providers: [
        { provide: AUTH_OPTIONS, useValue: options },
        JwtAuthGuard,
        { provide: APP_GUARD, useExisting: JwtAuthGuard },
      ],
      exports: [JwtAuthGuard, AUTH_OPTIONS],
    };
  }

  static forRootAsync(options: {
    inject?: InjectionToken[];
    useFactory: (...args: any[]) => AuthOptions | Promise<AuthOptions>;
  }): DynamicModule {
    return {
      module: AuthModule,
      providers: [
        {
          provide: AUTH_OPTIONS,
          inject: options.inject ?? [],
          useFactory: options.useFactory,
        },
        JwtAuthGuard,
        { provide: APP_GUARD, useExisting: JwtAuthGuard },
      ],
      exports: [JwtAuthGuard, AUTH_OPTIONS],
    };
  }
}
