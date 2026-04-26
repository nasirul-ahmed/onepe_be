import { PaymentsConfigModule } from '@configuration/payments';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { WalletModule } from '@modules/wallet/wallet.module';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE_CONFIG } from '@shared/constants';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { CashfreeProvider } from './providers/cashfree.provider';
import { RazorpayProvider } from './providers/razorpay.provider';
import { PaymentsService } from './services/payments.service';
import { WebhookController } from './services/webhook.service';
import { AppConfigModule } from '@configuration/app';
@Module({
  imports: [
    TypeOrmModule.forFeature([WalletTopups]),
    BullModule.registerQueueAsync(NOTIFICATION_QUEUE_CONFIG),
    CacheModule,
    MonitoringModule,
    AppConfigModule,
    PaymentsConfigModule,
    WalletModule,
  ],
  providers: [PaymentsService, PaymentProviderFactory, RazorpayProvider, CashfreeProvider],
  controllers: [WebhookController],
  exports: [PaymentsService, PaymentProviderFactory],
})
export class PaymentsModule {}
