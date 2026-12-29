import { DailySnapshotService } from '@modules/back-office/daily-snapshot.service';
import { DashboardService, reportFromSnapshot } from '@modules/back-office/dashboard.service';
import { MetricsService } from '@modules/back-office/metrics.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CMSRole } from '@shared/enums/cms-enums';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { CmsDayDto } from '../../dtos/cms/cms-back-office.dto';

const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

/** Back office BO2 (docs/plan-cms-back-office-lean.md): every CMS role reads the dashboard and the daily report. */
@ApiTags('cms')
@Controller('cms/dashboard')
@UseGuards(CmsAuthGuard)
export class CmsDashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  get() {
    return this.dashboard.dashboard();
  }
}

@ApiTags('cms')
@Controller('cms/reports/daily')
@UseGuards(CmsAuthGuard)
export class CmsReportsController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly snapshots: DailySnapshotService,
    private readonly metrics: MetricsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  daily(@Query(strict) query: CmsDayDto) {
    return this.dashboard.dailyReport(query.date);
  }

  /**
   * Super admin only: recompute a past day's frozen figures from the source tables, e.g. after a late webhook settled
   * a top-up. The "owed to users" figures are kept as captured. Audited with the figures before and after.
   */
  @Post(':date/rebuild')
  @HttpCode(200)
  @CmsRoles(CMSRole.SUPER_ADMIN)
  rebuild(@Param(strict) params: CmsDayDto, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(actor, 'report.rebuild', 'daily_report', async (m) => {
      const { before, after } = await this.snapshots.rebuild(params.date, actor.id ?? 'unknown', m);
      return {
        result: reportFromSnapshot(after, await this.metrics.rewardsPaid(params.date, params.date)),
        entityId: params.date,
        before: before && { figures: before.figures, gateways: before.gateways, operators: before.operators },
        after: { figures: after.figures, gateways: after.gateways, operators: after.operators },
      };
    });
  }
}
