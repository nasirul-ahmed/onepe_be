import { DynamicModule, Global, Module, Provider } from '@nestjs/common';
import { RedisDatabase, RedisModuleAsyncOptions, RedisModuleOptions, RedisModuleOptionsFactory } from './redis.types';
import { createRedisConnection, getRedisConnectionToken, getRedisOptionsToken } from './redis.utils';

@Global()
@Module({})
export class RedisModule {
  static forRoot(options: RedisModuleOptions, db?: RedisDatabase): DynamicModule {
    const config: RedisModuleOptions = { ...options, db };

    const optionsProvider: Provider = {
      provide: getRedisOptionsToken(db),
      useValue: config,
    };

    const connectionProvider: Provider = {
      provide: getRedisConnectionToken(db),
      useValue: createRedisConnection(config),
    };

    return {
      module: RedisModule,
      providers: [optionsProvider, connectionProvider],
      exports: [optionsProvider, connectionProvider],
    };
  }

  static forRootAsync(options: RedisModuleAsyncOptions, db?: RedisDatabase): DynamicModule {
    const connectionProvider: Provider = {
      provide: getRedisConnectionToken(db),
      useFactory: (opts: RedisModuleOptions) => createRedisConnection({ ...opts, db }),
      inject: [getRedisOptionsToken(db)],
    };

    return {
      module: RedisModule,
      imports: options.imports,
      providers: [...this.createAsyncProviders(options, db), connectionProvider],
      exports: [connectionProvider],
    };
  }

  private static createAsyncProviders(options: RedisModuleAsyncOptions, db?: RedisDatabase): Provider[] {
    if (options.useFactory) {
      return [
        {
          provide: getRedisOptionsToken(db),
          useFactory: options.useFactory,
          inject: options.inject || [],
        },
      ];
    }

    const useClass = options.useClass || options.useExisting;
    return [
      {
        provide: getRedisOptionsToken(db),
        async useFactory(factory: RedisModuleOptionsFactory): Promise<RedisModuleOptions> {
          return factory.createRedisModuleOptions();
        },
        inject: [useClass],
      },
      ...(options.useClass ? [{ provide: options.useClass, useClass: options.useClass }] : []),
    ];
  }
}
