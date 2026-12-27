import { JWTConfigModule } from '@configuration/jwt';
import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { CacheModule } from '@modules/cache/cache.module';
import { User } from '@modules/database/entities/user.entity';
import { JWTModule } from '@modules/jwt/jwt.module';
import { LocalCacheModule } from '@modules/local-cache/localCache.module';
import { SessionModule } from '@modules/session/session.module';
import { SmsModule } from '@modules/sms/sms.module';
import { MonitoringModule } from '@monitoring';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '@onepe/redis';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants/queue';
import { OTP } from '../database/entities/otp.entity';
import { UsersModule } from '../users/users.module';
import { AuthService } from './auth.service';
import { OTP_Providers } from './repositories/otp.repository';
import { OTPService } from './services/otp.service';

@Module({
  imports: [
    MonitoringModule,
    SmsModule,
    LocalCacheModule,
    RedisModule.forRootAsync({
      imports: [RedisClientConfigModule],
      inject: [RedisClientConfigService],
      useFactory: (config: RedisClientConfigService) => {
        return config.redis;
      },
    }),
    UsersModule,
    CacheModule,
    SessionModule,
    JWTModule,
    JWTConfigModule,
    TypeOrmModule.forFeature([User, OTP]),
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
  ],
  providers: [AuthService, OTPService, ...OTP_Providers],
  exports: [AuthService, BullModule],
})
export class AuthModule {}
