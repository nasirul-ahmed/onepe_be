import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { CacheModule as NestJsCacheModule } from '@nestjs/cache-manager';
import { Global, Module } from '@nestjs/common';
import { RedisDatabase, RedisModule } from '@onepe/redis';
import { MonitoringModule } from '../monitoring';
import { CacheService } from './cache.service';

@Global()
@Module({
  imports: [
    MonitoringModule,
    NestJsCacheModule.register(),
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
  providers: [CacheService],
  exports: [CacheService],
})
export class CacheModule {}
