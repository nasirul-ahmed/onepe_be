import { AppConfigModule } from '@configuration/app';
import { RedisClientConfigModule } from '@configuration/redis-client';
import { AppServiceModule } from '@modules/app-services/app-services.module';
import { AuthModule } from '@modules/auth';
import { BackOfficeModule } from '@modules/back-office/back-office.module';
import { BannersModule } from '@modules/banners/banners.module';
import { CmsModule } from '@modules/cms/cms.module';
import { DatabaseModule } from '@modules/database';
import { PlansModule } from '@modules/mobile-plans/plans.module';
import { NotificationModule } from '@modules/notification/notification.module';
import { PaymentsModule } from '@modules/payments/payments.module';
import { ProviderModule } from '@modules/provider/provider.module';
import { RewardsModule } from '@modules/rewards/rewards.module';
import { SearchModule } from '@modules/search/search.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { BillsModule } from '@modules/services/bills/bills.module';
import { MobileRechargeModule } from '@modules/services/mobile-recharge/mobile-recharge.module';
import { SessionModule } from '@modules/session/session.module';
import { UsersModule } from '@modules/users/users.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { GlobalRichExceptionFilter } from '@shared/fliters/GlobalExceptionFilter';
import { AuthContextGuard } from '@shared/guards/auth-context.guard';
import { AsyncSessionInterceptor } from '@shared/interceptors/async-session.interceptors';
import { SerializerInterceptor } from '@shared/interceptors/serializer.interceptor';
import { AppServicesController } from './controllers/app-services.controller';
import { AuthController } from './controllers/auth.controller';
import { BannerController } from './controllers/banner.controller';
import { BillsController } from './controllers/bills.controller';
import { CMS_CONTROLLERS } from './controllers/cms';
import { DemoPaymentsController } from './controllers/demo-payments.controller';
import { HealthController } from './controllers/health.controller';
import { PlansController } from './controllers/mobile-plans.controller';
import { MobileRechargeController } from './controllers/mobile-recharge.controller';
import { NotificationsController } from './controllers/notifications.controller';
import { InvitesController, RewardsController } from './controllers/rewards.controller';
import { SearchController } from './controllers/search.controller';
import { ServiceOrderController } from './controllers/service-order.controller';
import { UserController } from './controllers/user.controller';
import { WalletController } from './controllers/wallet.controller';
import { WebhookController } from './controllers/webhook.controller';

@Module({
  imports: [
    AppConfigModule,
    MonitoringModule,
    DatabaseModule,
    RedisClientConfigModule,
    EventEmitterModule.forRoot(),
    // Activates every @Cron in the app — today only ServiceOrderScheduler. The API, the BullMQ
    // processor and the crons share one process, and under pm2 cluster mode every instance runs every
    // cron, so each cron body coordinates with a per-order Redlock.
    ScheduleModule.forRoot(),
    AuthModule,
    BannersModule,
    UsersModule,
    WalletModule,
    PaymentsModule,
    SearchModule,
    AppServiceModule,
    SessionModule,
    MobileRechargeModule,
    BillsModule,
    RewardsModule,
    ServiceOrderModule,
    PlansModule,
    NotificationModule,
    // Phase B: CMS accounts, sign-in, guard and audit log. Its routes are all under /cms/*.
    CmsModule,
    BackOfficeModule, // services behind the /cms back-office controllers (BO1+)
    ProviderModule, // its CMS settings services are used by the /cms/recharge-providers controller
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
    DemoPaymentsController,
    MobileRechargeController,
    BillsController,
    ServiceOrderController,
    RewardsController,
    InvitesController,
    NotificationsController,
    PlansController,
    ...CMS_CONTROLLERS,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GlobalRichExceptionFilter,
    },
    // Resolves request.user / request.authError for every route; never blocks (see the guard).
    {
      provide: APP_GUARD,
      useClass: AuthContextGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AsyncSessionInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: SerializerInterceptor,
    },
  ],
})
export class AppModule {}
