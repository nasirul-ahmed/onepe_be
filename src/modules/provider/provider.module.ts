import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { RedisDatabase, RedisModule } from '@onepe/redis';
import { ProviderStatsService } from './provider-stats.service';
import { ProviderFactory } from './provider.factory';
import { DemoProvider } from './providers/demo.provider';

@Module({
  imports: [
    MonitoringModule,
    RedisModule.forRootAsync(
      {
        imports: [RedisClientConfigModule],
        inject: [RedisClientConfigService],
        useFactory: (config: RedisClientConfigService) => {
          return config.redis;
        },
      },
      RedisDatabase.DEFAULT,
    ),
  ],
  providers: [DemoProvider, ProviderFactory, ProviderStatsService],
  exports: [ProviderFactory, ProviderStatsService],
})
export class ProviderModule {}
