import { Provider, Type } from '@nestjs/common';
import { REDLOCK_CLIENT_MODULE_OPTIONS, REDLOCK_CLIENT_MODULE_PROVIDER } from './redlock-client.constants';
import {
  RedlockClientModuleAsyncOptions,
  RedlockClientModuleOptions,
  RedlockClientModuleOptionsFactory,
} from './redlock-client.interface';
import { RedlockClient } from './redlock.client';

export function createRedlockClient(options: RedlockClientModuleOptions): RedlockClient {
  return new RedlockClient(options);
}

export function createRedlockClientProviders(options: RedlockClientModuleOptions) {
  return [
    {
      provide: REDLOCK_CLIENT_MODULE_PROVIDER,
      inject: [],
      useFactory: () => createRedlockClient(options),
    },
    {
      provide: RedlockClient,
      useFactory: (client: RedlockClient) => client,
      inject: [REDLOCK_CLIENT_MODULE_PROVIDER],
    },
  ];
}

export function createRedlockClientAsyncProviders(options: RedlockClientModuleAsyncOptions) {
  const providers: Provider[] = [
    {
      provide: REDLOCK_CLIENT_MODULE_PROVIDER,
      useFactory: (ops: RedlockClientModuleOptions) => createRedlockClient(ops),
      inject: [REDLOCK_CLIENT_MODULE_OPTIONS],
    },
    {
      provide: RedlockClient,
      useFactory: (opt: RedlockClientModuleOptions) => {
        return new RedlockClient(opt);
      },
      inject: [REDLOCK_CLIENT_MODULE_OPTIONS],
    },
  ];

  if (options.useClass) {
    const useClass = options.useClass as Type<RedlockClientModuleOptionsFactory>;
    providers.push(
      ...[
        {
          provide: REDLOCK_CLIENT_MODULE_OPTIONS,
          useFactory: async (optionsFactory: RedlockClientModuleOptionsFactory) =>
            optionsFactory.createRedlockClientModuleOptions(),
          inject: [useClass],
        },
        {
          provide: useClass,
          useClass,
        },
      ],
    );
  }

  if (options.useFactory) {
    providers.push({
      provide: REDLOCK_CLIENT_MODULE_OPTIONS,
      useFactory: options.useFactory,
      inject: options.inject || [],
    });
  }

  return providers;
}
