import { AppConfigModule } from '@configuration/app';
import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { DatabaseModule } from '@modules/database/database.module';
import { MonitoringModule } from '@monitoring';
import { BullModule } from '@nestjs/bullmq';
// import { CacheModule } from '@nestjs/cache-manager';
import { CacheModule } from '@modules/cache/cache.module';
import { Module } from '@nestjs/common';
import { RedisModule } from '@onepe/redis';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants';
import { HealthController } from '../controllers/health.controller';
import { NotificationModule } from '../domain/notification.module';

@Module({
  imports: [
    AppConfigModule,
    MonitoringModule,
    DatabaseModule,
    CacheModule,
    RedisModule.forRootAsync({
      imports: [RedisClientConfigModule],
      inject: [RedisClientConfigService],
      useFactory: (config: RedisClientConfigService) => {
        return config.redis;
      },
    }),
    // BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
    NotificationModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
