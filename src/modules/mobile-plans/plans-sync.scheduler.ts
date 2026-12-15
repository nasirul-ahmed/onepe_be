import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlansSyncService } from './plans-sync.service';

@Injectable()
export class PlanSyncScheduler {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly syncService: PlansSyncService,
  ) {}

  // 2am on 1st of every month — low traffic window
  @Cron('0 2 1 * *')
  async monthlySync(): Promise<void> {
    this.monitor.info('Starting monthly plan sync');

    await this.syncService.syncAllPlans();

    this.monitor.info('Monthly plan sync complete');
  }
}
