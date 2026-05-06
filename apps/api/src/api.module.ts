import { AppServiceModule } from '@modules/app-services/app-services.module';
import { AuthModule } from '@modules/auth';
import { BannersModule } from '@modules/banners/banners.module';
import { PaymentsModule } from '@modules/payments/payments.module';
import { SearchModule } from '@modules/search/search.module';
import { SessionModule } from '@modules/session/session.module';
import { UsersModule } from '@modules/users/users.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { BullModule } from '@nestjs/bullmq';
import { ClassSerializerInterceptor, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants';
import { JwtMiddleware } from '@shared/middlewares/jwt.middleware';
import { AppServicesController } from './controllers/app-services.controller';
import { AuthController } from './controllers/auth.controller';
import { BannerController } from './controllers/banner.controller';
import { SearchController } from './controllers/search.controller';
import { UserController } from './controllers/user.controller';
import { WalletController } from './controllers/wallet.controller';
import { WebhookController } from './controllers/webhook.controller';

@Module({
  imports: [
    AuthModule,
    BannersModule,
    UsersModule,
    WalletModule,
    PaymentsModule,
    SearchModule,
    AppServiceModule,
    SessionModule,
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
  ],
  controllers: [
    AuthController,
    UserController,
    WalletController,
    BannerController,
    SearchController,
    AppServicesController,
    WebhookController,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: ClassSerializerInterceptor,
    },
  ],
})
export class ApiModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(JwtMiddleware).forRoutes('*');
    // .forRoutes({ path: 'wallet/*', method: RequestMethod.POST });
  }
}
