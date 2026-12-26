import { CmsModule } from '@modules/cms/cms.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { SessionModule } from '@modules/session/session.module';
import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { DailySnapshotScheduler } from './daily-snapshot.scheduler';
import { DailySnapshotService } from './daily-snapshot.service';
import { DashboardService } from './dashboard.service';
import { MetricsService } from './metrics.service';
import { MoneyActionsService } from './money-actions.service';
import { MoneyRecordsService } from './money-records.service';
import { OwnerAlertsService } from './owner-alerts.service';
import { WorkQueuesService } from './work-queues.service';

/**
 * Back office (docs/plan-cms-back-office-lean.md): read models over customers and their money (BO1), the dashboard,
 * daily report and snapshots (BO2), and money actions with two-person approval, work queues and owner alerts (BO3).
 * Routes live in src/controllers/cms/cms-back-office.controller.ts, cms-reports.controller.ts and
 * cms-money-actions.controller.ts.
 */
@Module({
  imports: [SessionModule, CmsModule, ServiceOrderModule],
  providers: [
    CustomersService,
    MoneyRecordsService,
    MetricsService,
    DailySnapshotService,
    DailySnapshotScheduler,
    DashboardService,
    OwnerAlertsService,
    MoneyActionsService,
    WorkQueuesService,
  ],
  exports: [
    CustomersService,
    MoneyRecordsService,
    DailySnapshotService,
    DashboardService,
    OwnerAlertsService,
    MoneyActionsService,
    WorkQueuesService,
    SessionModule,
    ServiceOrderModule,
  ],
})
export class BackOfficeModule {}
