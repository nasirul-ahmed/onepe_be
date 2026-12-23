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
    if (!this.syncService.isConfigured()) {
      // Dev and demo run on seeded plans; skipping avoids one failing HTTP call per operator/circle.
      this.monitor.info('Monthly plan sync skipped: PLANS_API_URL / PLANS_API_KEY not set');
      return;
    }

    this.monitor.info('Starting monthly plan sync');

    await this.syncService.syncAllPlans();

    this.monitor.info('Monthly plan sync complete');
  }
}
