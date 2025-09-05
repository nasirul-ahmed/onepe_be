import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { JwtMiddleware } from '@shared/middlewares/jwt.middleware';
import { AppConfigModule, AppConfigService } from './configuration/app';
import { DatabaseConfigModule } from './configuration/database';
import { PaymentsConfigModule } from './configuration/payments';
import { SecurityConfigModule } from './configuration/security';
import { HealthModule } from './health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { CacheModule } from './modules/cache/cache.module';
import { MonitoringModule } from './modules/monitoring';
import { NotificationModule } from './modules/notifications/notification.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PlansModule } from './modules/plans/plans.module';
import { TransactionsModule } from './modules/transactions/transactions.module';
import { UsersModule } from './modules/users/users.module';
import { WalletModule } from './modules/wallet/wallet.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    HealthModule,
    MonitoringModule,
    AppConfigModule,
    DatabaseConfigModule,
    PaymentsConfigModule,
    SecurityConfigModule,
    CacheModule,
    AuthModule,
    UsersModule,
    NotificationModule,
    PaymentsModule,
    TransactionsModule,
    WalletModule,
    PlansModule,
  ],
  providers: [
    AppConfigService,
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class AppModule implements NestModule {
  constructor() {}

  configure(consumer: MiddlewareConsumer) {
    // Simple middleware setup - just JWT
    consumer.apply(JwtMiddleware).forRoutes('*');
  }
}
