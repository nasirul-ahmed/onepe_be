import { Circle } from '@modules/database/entities/circle.entity';
import { Operator } from '@modules/database/entities/operator.entity';
import { Plan } from '@modules/database/entities/plan.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { PlansService } from './plans.service';

@Module({
  imports: [TypeOrmModule.forFeature([Plan, Operator, Circle]), MonitoringModule, CacheModule],

  providers: [PlansService],
  exports: [PlansService],
})
export class PlansModule {}
