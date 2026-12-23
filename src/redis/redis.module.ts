import { DynamicModule, Global, Module, OnApplicationShutdown, Provider } from '@nestjs/common';
import {
  Redis,
  RedisDatabase,
  RedisModuleAsyncOptions,
  RedisModuleOptions,
  RedisModuleOptionsFactory,
} from './redis.types';
import { createRedisConnection, getRedisConnectionToken, getRedisOptionsToken } from './redis.utils';

/**
 * Closes the connection this module instance created. Without it the ioredis socket outlives
 * `app.close()`, so graceful shutdown never completes and test processes never exit.
 * Runs at application shutdown (after module destroy hooks) so consumers can still use Redis while stopping.
 */
class RedisConnectionCloser implements OnApplicationShutdown {
  constructor(private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.status === 'end') return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}

const CLOSER_TOKEN = Symbol('RedisConnectionCloser');

function closerProvider(db?: RedisDatabase): Provider {
  return {
    provide: CLOSER_TOKEN,
    useFactory: (redis: Redis) => new RedisConnectionCloser(redis),
    inject: [getRedisConnectionToken(db)],
  };
}

@Global()
@Module({})
export class RedisModule {
  /**
   * `db` only names the injection token (see `InjectRedis`). The logical Redis database comes from the
   * options (`REDIS_DB`); it used to be overwritten with the enum value, which put every key in DB 0 (M12.16).
   */
  static forRoot(options: RedisModuleOptions, db?: RedisDatabase): DynamicModule {
    const config: RedisModuleOptions = { ...options };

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
      providers: [optionsProvider, connectionProvider, closerProvider(db)],
      exports: [optionsProvider, connectionProvider],
    };
  }

  /** As `forRoot`: `db` picks the token; the connection uses the factory's `db` (`REDIS_DB`). */
  static forRootAsync(options: RedisModuleAsyncOptions, db?: RedisDatabase): DynamicModule {
    const connectionProvider: Provider = {
      provide: getRedisConnectionToken(db),
      useFactory: (opts: RedisModuleOptions) => createRedisConnection(opts),
      inject: [getRedisOptionsToken(db)],
    };

    return {
      module: RedisModule,
      imports: options.imports,
      providers: [...this.createAsyncProviders(options, db), connectionProvider, closerProvider(db)],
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
