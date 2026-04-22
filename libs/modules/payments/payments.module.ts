import { PaymentsConfigModule } from '@configuration/payments';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { Payment } from '../database/entities/payment.entity';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { CashfreeProvider } from './providers/cashfree.provider';
import { RazorpayProvider } from './providers/razorpay.provider';
import { PaymentsService } from './services/payments.service';
import { WebhookController } from './services/webhook.service';
@Module({
  imports: [TypeOrmModule.forFeature([Payment]), CacheModule, MonitoringModule, PaymentsConfigModule],
  providers: [PaymentsService, PaymentProviderFactory, RazorpayProvider, CashfreeProvider],
  controllers: [WebhookController],
  exports: [PaymentsService, PaymentProviderFactory],
})
export class PaymentsModule {}
