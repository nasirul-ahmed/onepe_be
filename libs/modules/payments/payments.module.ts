import { PaymentsConfigModule } from '@configuration/payments';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { Payment } from '../database/entities/payment.entity';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { GatewayResponseHandler } from './handlers/gateway-response.handler';
import { CashfreeProvider } from './providers/cashfree.provider';
import { DemoPaymentProvider } from './providers/demo.provider';
import { RazorpayProvider } from './providers/razorpay.provider';
import { PaymentsService } from './services/payments.service';
import { WebhookService } from './services/webhook.service';
import { PaymentOperationsStrategy } from './strategies/payment-operations.strategy';

@Module({
  imports: [TypeOrmModule.forFeature([Payment]), CacheModule, MonitoringModule, PaymentsConfigModule],
  providers: [
    PaymentsService,
    WebhookService,
    PaymentProviderFactory,
    PaymentOperationsStrategy,
    GatewayResponseHandler,
    RazorpayProvider,
    CashfreeProvider,
    DemoPaymentProvider,
  ],
  exports: [PaymentsService, PaymentProviderFactory],
})
export class PaymentsModule {}
