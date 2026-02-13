import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { RedisClientConfigModule, RedisClientConfigService } from '@onepe/configuration/redis-client';
import { AuthController } from './auth.controller';
import { AuthProxy } from './auth.proxy';

@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        name: 'AUTH_SERVICE',
        imports: [RedisClientConfigModule],
        inject: [RedisClientConfigService],
        useFactory: (redisConfig: RedisClientConfigService) => {
          return { transport: Transport.REDIS, options: redisConfig.redis };
        },
      },
    ]),
  ],
  controllers: [AuthController],
  providers: [AuthProxy],
})
export class AuthModule {}
