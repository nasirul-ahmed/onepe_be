import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { RegisterQueueAsyncOptions } from '@nestjs/bullmq';

export const NOTIFICATION_QUEUE = 'be_notification_queue';

export const NOTIFICATION_QUEUE_CONFIG: RegisterQueueAsyncOptions = {
  name: NOTIFICATION_QUEUE,
  imports: [RedisClientConfigModule],
  inject: [RedisClientConfigService],
  useFactory: (config: RedisClientConfigService) => ({
    connection: config.redis,
    prefix: `${(config as any).keyPrefix || "bullmq"}:`,
    defaultJobOptions: {
      removeOnComplete: 50,
      removeOnFail: 100,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2000,
      },
    },
  }),
};
