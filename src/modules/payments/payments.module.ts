import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { Payment } from './entities/payment.entity';
import { PaymentsController } from './payments.controller';
import { CashfreeProvider } from './providers/cashfree.provider';
import { DemoPaymentProvider } from './providers/demo.provider';
import { RazorpayProvider } from './providers/razorpay.provider';
import { PaymentsService } from './services/payments.service';
import { WebhookService } from './services/webhook.service';

@Module({
  imports: [TypeOrmModule.forFeature([Payment]), CacheModule, MonitoringModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, WebhookService, RazorpayProvider, CashfreeProvider, DemoPaymentProvider],
  exports: [PaymentsService],
})
export class PaymentsModule {}
