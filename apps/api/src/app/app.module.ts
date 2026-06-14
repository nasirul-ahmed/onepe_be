import { AppConfigModule } from '@configuration/app';
import { RedisClientConfigModule } from '@configuration/redis-client';
import { DatabaseModule } from '@modules/database';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { RedisModule } from '@onepe/redis';
import { ApiModule } from '../api.module';
import { HealthController } from '../controllers/health.controller';
import { AsyncSessionInterceptor } from '@shared/interceptors/async-session.interceptors';
import { APP_INTERCEPTOR } from '@nestjs/core';

@Module({
  imports: [AppConfigModule, MonitoringModule, DatabaseModule, RedisModule, RedisClientConfigModule, ApiModule],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: AsyncSessionInterceptor,
    },
  ],
})
export class AppModule {}
