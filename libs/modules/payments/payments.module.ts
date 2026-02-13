import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentsConfigModule } from 'src/configuration/payments';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { Payment } from '../database/entities/payment.entity';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { GatewayResponseHandler } from './handlers/gateway-response.handler';
import { PaymentsController } from './payments.controller';
import { CashfreeProvider } from './providers/cashfree.provider';
import { DemoPaymentProvider } from './providers/demo.provider';
import { RazorpayProvider } from './providers/razorpay.provider';
import { PaymentsService } from './services/payments.service';
import { WebhookService } from './services/webhook.service';
import { PaymentOperationsStrategy } from './strategies/payment-operations.strategy';

@Module({
  imports: [TypeOrmModule.forFeature([Payment]), CacheModule, MonitoringModule, PaymentsConfigModule],
  controllers: [PaymentsController],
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
