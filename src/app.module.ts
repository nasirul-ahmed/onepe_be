import { AppServiceModule } from '@modules/app-services/app-services.module';
import { AuthModule } from '@modules/auth';
import { BannersModule } from '@modules/banners/banners.module';
import { PaymentsModule } from '@modules/payments/payments.module';
import { SearchModule } from '@modules/search/search.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { MobileRechargeModule } from '@modules/services/mobile-recharge/mobile-recharge.module';
import { SessionModule } from '@modules/session/session.module';
import { UsersModule } from '@modules/users/users.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { ClassSerializerInterceptor, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppConfigModule } from '@configuration/app';
import { RedisClientConfigModule } from '@configuration/redis-client';
import { DatabaseModule } from '@modules/database';
import { NotificationModule } from '@modules/notification/notification.module';
import { MonitoringModule } from '@monitoring';
import { AsyncSessionInterceptor } from '@shared/interceptors/async-session.interceptors';
import { HealthController } from './controllers/health.controller';
import { JwtMiddleware } from '@shared/middlewares/jwt.middleware';
import { AppServicesController } from './controllers/app-services.controller';
import { AuthController } from './controllers/auth.controller';
import { BannerController } from './controllers/banner.controller';
import { PlansController } from './controllers/mobile-plans.controller';
import { MobileRechargeController } from './controllers/mobile-recharge.controller';
import { SearchController } from './controllers/search.controller';
import { ServiceOrderController } from './controllers/service-order.controller';
import { UserController } from './controllers/user.controller';
import { WalletController } from './controllers/wallet.controller';
import { WebhookController } from './controllers/webhook.controller';
import { PlansModule } from '@modules/mobile-plans/plans.module';

@Module({
  imports: [
    AppConfigModule,
    MonitoringModule,
    DatabaseModule,
    RedisClientConfigModule,
    EventEmitterModule.forRoot(),
    AuthModule,
    BannersModule,
    UsersModule,
    WalletModule,
    PaymentsModule,
    SearchModule,
    AppServiceModule,
    SessionModule,
    MobileRechargeModule,
    ServiceOrderModule,
    PlansModule,
    NotificationModule,
  ],
  controllers: [
    HealthController,
    AuthController,
    UserController,
    WalletController,
    BannerController,
    SearchController,
    AppServicesController,
    WebhookController,
    MobileRechargeController,
    ServiceOrderController,
    PlansController,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: AsyncSessionInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ClassSerializerInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(JwtMiddleware).forRoutes('*');
    // .forRoutes({ path: 'wallet/*', method: RequestMethod.POST });
  }
}
