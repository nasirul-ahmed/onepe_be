import { SessionModule } from '@modules/session/session.module';
import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { DailySnapshotScheduler } from './daily-snapshot.scheduler';
import { DailySnapshotService } from './daily-snapshot.service';
import { DashboardService } from './dashboard.service';
import { MetricsService } from './metrics.service';
import { MoneyRecordsService } from './money-records.service';

/**
 * Back office (docs/plan-cms-back-office-lean.md): read models over customers and their money for the CMS (BO1), and
 * the dashboard, daily report and daily snapshots (BO2). Routes live in src/controllers/cms/cms-back-office.controller.ts
 * and cms-reports.controller.ts.
 */
@Module({
  imports: [SessionModule],
  providers: [
    CustomersService,
    MoneyRecordsService,
    MetricsService,
    DailySnapshotService,
    DailySnapshotScheduler,
    DashboardService,
  ],
  exports: [CustomersService, MoneyRecordsService, DailySnapshotService, DashboardService, SessionModule],
})
export class BackOfficeModule {}
