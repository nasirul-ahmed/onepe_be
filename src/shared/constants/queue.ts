import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { RegisterQueueAsyncOptions } from '@nestjs/bullmq';

export const NOTIFICATION_QUEUE = 'be_notification_queue';

export const NOTIFICATION_QUEUE_CONFIG: RegisterQueueAsyncOptions = {
  name: NOTIFICATION_QUEUE,
  imports: [RedisClientConfigModule],
  inject: [RedisClientConfigService],
  useFactory: (config: RedisClientConfigService) => {
    // BullMQ does not support ioredis `keyPrefix`: its Lua scripts receive prefixed KEYS but build job
    // keys themselves, so index keys and job hashes end up under different names ("Missing key for job N").
    // Strip it from the connection and namespace through BullMQ's own `prefix` instead.
    const { keyPrefix, ...connection } = config.redis;
    const namespace = keyPrefix?.replace(/:+$/, '');

    return {
      connection,
      prefix: namespace ? `${namespace}:bullmq` : 'bullmq',
      defaultJobOptions: {
        removeOnComplete: 50,
        removeOnFail: 100,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
      },
    };
  },
};
