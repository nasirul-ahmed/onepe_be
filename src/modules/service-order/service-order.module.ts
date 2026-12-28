import { ServiceOrder } from '@modules/database/entities/service-order.entity';
import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { ProviderModule } from '@modules/provider/provider.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderPlacementService } from './order-placement.service';
import { ServiceOrderProcessor } from './service-order.processor';
import { ServiceOrderScheduler } from './service-order.scheduler';
import { ServiceOrderService } from './service-order.service';

@Module({
  imports: [
    MonitoringModule,
    WalletModule,
    ProviderModule,
    // Entities only. Custom repositories are ordinary providers (below), not TypeORM entities.
    TypeOrmModule.forFeature([ServiceOrder]),
  ],
  providers: [
    ServiceOrderRepository,
    OrderPlacementService,
    ServiceOrderProcessor,
    ServiceOrderScheduler,
    ServiceOrderService,
  ],
  exports: [
    ServiceOrderRepository,
    OrderPlacementService,
    ServiceOrderService,
    ServiceOrderProcessor,
    ServiceOrderScheduler,
  ],
})
export class ServiceOrderModule {}
