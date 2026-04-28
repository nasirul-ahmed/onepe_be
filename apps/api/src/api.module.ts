import { AuthModule } from '@modules/auth';
import { BannersModule } from '@modules/banners/banners.module';
import { PaymentsModule } from '@modules/payments/payments.module';
import { UsersModule } from '@modules/users/users.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { BullModule } from '@nestjs/bullmq';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants';
import { JwtMiddleware } from '@shared/middlewares/jwt.middleware';
import { AuthController } from './controllers/auth.controller';
import { BannerController } from './controllers/banner.controller';
import { UserController } from './controllers/user.controller';
import { WalletController } from './controllers/wallet.controller';

@Module({
  imports: [
    AuthModule,
    BannersModule,
    UsersModule,
    WalletModule,
    PaymentsModule,
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
  ],
  controllers: [AuthController, UserController, WalletController, BannerController],
  providers: [],
})
export class ApiModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(JwtMiddleware).forRoutes('*');
    // .forRoutes({ path: 'wallet/*', method: RequestMethod.POST });
  }
}
