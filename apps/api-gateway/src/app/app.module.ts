import { AppConfigModule } from '@configuration/app';
import { Module } from '@nestjs/common';
import { HealthController } from '../controllers/health.controller';
import { MonitoringModule } from '@monitoring';
import { RedisClientConfigModule } from '@configuration/redis-client';

@Module({
  imports: [AppConfigModule, MonitoringModule, RedisClientConfigModule],
  controllers: [HealthController],
})
export class AppModule {}
