import { Inject } from '@nestjs/common';
import { ModuleMetadata, Type } from '@nestjs/common/interfaces';
import * as ioredis from 'ioredis';

/** ---- ENUM ---- */
export enum RedisDatabase {
  DEFAULT = 0,
  KEYSPACE_EVENTS = 1,
  CACHE_L1 = 2,
}

/** ---- TYPES ---- */
export type Redis = ioredis.Redis;
export type RedisModuleOptions = ioredis.RedisOptions;

export interface RedisModuleOptionsFactory {
  createRedisModuleOptions(): Promise<RedisModuleOptions> | RedisModuleOptions;
}

export interface RedisModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: any[];
  useClass?: Type<RedisModuleOptionsFactory>;
  useExisting?: Type<RedisModuleOptionsFactory>;
  useFactory?: (...args: any[]) => Promise<RedisModuleOptions> | RedisModuleOptions;
}

/** ---- CONSTANTS ---- */
export const REDIS_MODULE_CONNECTION = 'default';
export const REDIS_MODULE_CONNECTION_TOKEN = 'RedisModuleConnectionToken';
export const REDIS_MODULE_OPTIONS_TOKEN = 'RedisModuleOptionsToken';

/** ---- DECORATOR ---- */
import { getRedisConnectionToken } from './redis.utils';
export const InjectRedis = (db?: RedisDatabase): ReturnType<typeof Inject> => Inject(getRedisConnectionToken(db));
