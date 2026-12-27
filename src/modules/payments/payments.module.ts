import { PaymentsConfigModule } from '@configuration/payments';
import { PaymentGatewayEntity } from '@modules/database/entities/payment-gateway.entity';
import { PaymentWebhookEvent } from '@modules/database/entities/payment-webhook-event.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { WalletModule } from '@modules/wallet/wallet.module';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { DemoPaymentsService } from './demo-payments.service';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { PaymentGatewayAdminService } from './payment-gateway-admin.service';
import { PaymentGatewaySettingsService } from './payment-gateway-settings.service';
import { PaymentsService } from './payments.service';
import { CashfreeProvider } from './providers/cashfree.provider';
import { DemoPaymentProvider } from './providers/demo.provider';
import { RazorpayProvider } from './providers/razorpay.provider';
import { TopupReconcileScheduler } from './topup-reconcile.scheduler';
// import { WebhookController } from './services/webhook.service';
import { AppConfigModule } from '@configuration/app';
import { RedisClientConfigModule, RedisClientConfigService } from '@configuration/redis-client';
import { RedlockClientModule } from '@modules/redlock/redlock-client.module';
@Module({
  imports: [
    TypeOrmModule.forFeature([WalletTopups, PaymentWebhookEvent, PaymentGatewayEntity]),
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
    CacheModule,
    MonitoringModule,
    AppConfigModule,
    PaymentsConfigModule,
    WalletModule,
    RedlockClientModule.forRootAsync({
      imports: [RedisClientConfigModule],
      inject: [RedisClientConfigService],
      useFactory: (redisConfig: RedisClientConfigService) => {
        return {
          redisConfigs: [redisConfig.redis],
          options: {
            retryCount: 0,
            retryDelay: 200,
          },
        };
      },
    }),
  ],
  providers: [
    PaymentsService,
    TopupReconcileScheduler,
    PaymentProviderFactory,
    PaymentGatewaySettingsService,
    PaymentGatewayAdminService,
    RazorpayProvider,
    CashfreeProvider,
    DemoPaymentProvider,
    DemoPaymentsService,
  ],
  // controllers: [WebhookController],
  exports: [
    PaymentsService,
    PaymentProviderFactory,
    DemoPaymentsService,
    PaymentGatewaySettingsService,
    PaymentGatewayAdminService,
  ],
})
export class PaymentsModule {}
