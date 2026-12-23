import Redis from 'ioredis';
import {
  REDIS_MODULE_CONNECTION,
  REDIS_MODULE_CONNECTION_TOKEN,
  REDIS_MODULE_OPTIONS_TOKEN,
  RedisDatabase,
  RedisModuleOptions,
} from './redis.types';

// Maps the enum to token names only. Which Redis DB a connection uses comes from its options (REDIS_DB).
const redisDatabaseMap: Record<RedisDatabase, number> = {
  [RedisDatabase.DEFAULT]: 0,
  [RedisDatabase.KEYSPACE_EVENTS]: 0,
  [RedisDatabase.CACHE_L1]: 0,
};

export function getRedisDatabaseIndex(db?: RedisDatabase): number {
  return db !== undefined ? redisDatabaseMap[db] : redisDatabaseMap[RedisDatabase.DEFAULT];
}

export function getRedisOptionsToken(db?: RedisDatabase): string {
  return `${getRedisDatabaseIndex(db) || REDIS_MODULE_CONNECTION}_${REDIS_MODULE_OPTIONS_TOKEN}`;
}

export function getRedisConnectionToken(db?: RedisDatabase): string {
  return `${getRedisDatabaseIndex(db) || REDIS_MODULE_CONNECTION}_${REDIS_MODULE_CONNECTION_TOKEN}`;
}

export function createRedisConnection(options: RedisModuleOptions): Redis {
  const redis = new Redis(options);

  redis.on('connect', () => console.debug('Redis connecting'));
  redis.on('ready', () => console.info('Redis connected'));
  redis.on('reconnecting', () => console.debug('Redis reconnecting'));
  redis.on('end', () => console.info('Redis end'));
  redis.on('error', (err) => console.error('Redis ' + err));

  process.once('SIGTERM', () => {
    console.log('quit redis. start');
    redis.disconnect();
    console.log('quit redis. finish');
  });

  return redis;
}
