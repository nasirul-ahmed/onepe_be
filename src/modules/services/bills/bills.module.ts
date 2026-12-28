import { AppServiceModule } from '@modules/app-services/app-services.module';
import { BillQuote } from '@modules/database/entities/bill-quote.entity';
import { Biller } from '@modules/database/entities/biller.entity';
import { ProviderModule } from '@modules/provider/provider.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillPaymentService } from './bill-payment.service';
import { BillersService } from './billers.service';

@Module({
  imports: [
    MonitoringModule,
    AppServiceModule,
    ProviderModule,
    ServiceOrderModule,
    TypeOrmModule.forFeature([Biller, BillQuote]),
  ],
  providers: [BillersService, BillPaymentService],
  exports: [BillersService, BillPaymentService],
})
export class BillsModule {}
