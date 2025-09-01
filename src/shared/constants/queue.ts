import { RegisterQueueAsyncOptions } from '@nestjs/bullmq';
import { RedisClientConfigModule } from 'src/configuration/redis-client';
import { RedisClientConfigService } from 'src/configuration/redis-client/configuration.service';

export const NOTIFICATION_QUEUE = 'be_notification_queue';

export const NOTIFICATION_QUEUE_CONFIG: RegisterQueueAsyncOptions = {
  name: NOTIFICATION_QUEUE,
  imports: [RedisClientConfigModule],
  inject: [RedisClientConfigService],
  useFactory: (config: RedisClientConfigService) => ({
    connection: config.redis,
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
