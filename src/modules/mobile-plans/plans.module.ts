import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { OperatorCircleRepository } from '@modules/database/repositories/operator-circle.repository';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { PlansSyncService } from './plans-sync.service';
import { PlansService } from './plans.service';

@Module({
  imports: [
    MonitoringModule,
    CacheModule,
    TypeOrmModule.forFeature([MobilePlan, OperatorCircle, OperatorCircleRepository]),
  ],
  providers: [OperatorCircleRepository, PlansService, PlansSyncService],
  exports: [OperatorCircleRepository, PlansService, PlansSyncService],
})
export class PlansModule {}
