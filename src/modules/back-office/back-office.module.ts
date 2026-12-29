import { CmsModule } from '@modules/cms/cms.module';
import { PlansModule } from '@modules/mobile-plans/plans.module';
import { RewardAccountModule } from '@modules/reward-account/reward-account.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { SessionModule } from '@modules/session/session.module';
import { Module } from '@nestjs/common';
import { BankChecksService } from './bank-checks.service';
import { CustomersService } from './customers.service';
import { DailySnapshotScheduler } from './daily-snapshot.scheduler';
import { DailySnapshotService } from './daily-snapshot.service';
import { DashboardService } from './dashboard.service';
import { MetricsService } from './metrics.service';
import { MoneyActionsService } from './money-actions.service';
import { MoneyRecordsService } from './money-records.service';
import { OwnerAlertsService } from './owner-alerts.service';
import { PlanPriceAlertsService } from './plan-price-alerts.service';
import { WorkQueuesService } from './work-queues.service';

/**
 * Back office (docs/plan-cms-back-office-lean.md): read models over customers and their money (BO1), the dashboard,
 * daily report and snapshots (BO2), and money actions with two-person approval, work queues and owner alerts (BO3),
 * the daily bank check (BO4), and plan price alerts (M11.9). Routes live in src/controllers/cms/cms-back-office.controller.ts,
 * cms-reports.controller.ts, cms-money-actions.controller.ts and cms-bank-checks.controller.ts.
 */
@Module({
  imports: [SessionModule, CmsModule, ServiceOrderModule, PlansModule, RewardAccountModule],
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
    BankChecksService,
    PlanPriceAlertsService,
  ],
  exports: [
    CustomersService,
    MoneyRecordsService,
    MetricsService,
    DailySnapshotService,
    DashboardService,
    OwnerAlertsService,
    MoneyActionsService,
    WorkQueuesService,
    BankChecksService,
    PlanPriceAlertsService,
    SessionModule,
    ServiceOrderModule,
  ],
})
export class BackOfficeModule {}
