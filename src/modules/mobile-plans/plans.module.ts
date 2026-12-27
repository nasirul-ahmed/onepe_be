import { IntegrationsConfigModule } from '@configuration/integrations';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { OperatorCircleRepository } from '@modules/database/repositories/operator-circle.repository';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { PlanSyncScheduler } from './plans-sync.scheduler';
import { PlansSyncService } from './plans-sync.service';
import { PlansService } from './plans.service';

@Module({
  imports: [
    IntegrationsConfigModule,
    MonitoringModule,
    CacheModule,
    TypeOrmModule.forFeature([MobilePlan, OperatorCircle]),
  ],
  providers: [OperatorCircleRepository, PlansService, PlansSyncService, PlanSyncScheduler],
  exports: [OperatorCircleRepository, PlansService, PlansSyncService],
})
export class PlansModule {}
