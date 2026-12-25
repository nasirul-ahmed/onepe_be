import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { RechargeProviderEntity } from '@modules/database/entities/recharge-provider.entity';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisDatabase, RedisModule } from '@onepe/redis';
import { ProviderStatsService } from './provider-stats.service';
import { ProviderFactory } from './provider.factory';
import { DemoProvider } from './providers/demo.provider';
import { RechargeProviderAdminService } from './recharge-provider-admin.service';
import { RechargeProviderSettingsService } from './recharge-provider-settings.service';

@Module({
  imports: [
    MonitoringModule,
    TypeOrmModule.forFeature([RechargeProviderEntity]),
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
  providers: [
    DemoProvider,
    ProviderFactory,
    ProviderStatsService,
    RechargeProviderSettingsService,
    RechargeProviderAdminService,
  ],
  exports: [ProviderFactory, ProviderStatsService, RechargeProviderSettingsService, RechargeProviderAdminService],
})
export class ProviderModule {}
