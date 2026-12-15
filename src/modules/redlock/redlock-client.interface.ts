import { IRedisClientConfigService } from '@configuration/redis-client';
import { ModuleMetadata, Type } from '@nestjs/common';
import Redis from 'ioredis';
import Redlock from 'redlock';

type RedlockOptions = ConstructorParameters<typeof Redlock>[1];

export interface RedlockClientModuleOptions {
  redisClients?: Redis[];
  redisConfigs?: IRedisClientConfigService[];
  options?: Partial<RedlockOptions>;
}

export interface RedlockClientModuleOptionsFactory {
  createRedlockClientModuleOptions(): Promise<RedlockClientModuleOptions> | RedlockClientModuleOptions;
}

export interface RedlockClientModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  useFactory?: (...args: any[]) => Promise<RedlockClientModuleOptions> | RedlockClientModuleOptions;
  inject?: any[];
  useClass?: Type<RedlockClientModuleOptionsFactory>;
}
