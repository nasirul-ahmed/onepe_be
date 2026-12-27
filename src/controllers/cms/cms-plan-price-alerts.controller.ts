import { PlanPriceAlertsService } from '@modules/back-office/plan-price-alerts.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CMS_ADMINS, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import {
  CmsPlanPriceAlertReviewDto,
  CmsPlanPriceAlertsQueryDto,
  CmsPlanVisibilityDto,
} from '../../dtos/cms/cms-back-office.dto';

const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

/** M11.9: recharges refused because a plan's price had changed. Everyone in the CMS can look; admins can act. */
@ApiTags('cms')
@Controller('cms/plan-price-alerts')
@UseGuards(CmsAuthGuard)
export class CmsPlanPriceAlertsController {
  constructor(
    private readonly alerts: PlanPriceAlertsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list(@Query(strict) query: CmsPlanPriceAlertsQueryDto) {
    return this.alerts.list(query.state ?? 'open', query.limit, query.cursor);
  }

  @Get('count')
  async count() {
    return { open: await this.alerts.openCount() };
  }

  @Post(':id/review')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsPlanPriceAlertReviewDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(actor, 'plan_price_alert.review', 'plan_price_alert', (m) =>
      this.alerts.review(actor, id, body.note, m),
    );
  }

  /** Stop selling the plan, or sell it again. */
  @Post(':id/plan-visibility')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  setPlanVisibility(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsPlanVisibilityDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(
      actor,
      body.hidden ? 'plan.hide' : 'plan.show',
      'mobile_plan',
      (m) => this.alerts.setPlanHidden(id, body.hidden, m),
      () => this.alerts.forgetCachedPlans(id),
    );
  }

  /** Fetch this operator and circle's plans from the provider now. */
  @Post(':id/refresh-plans')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  async refreshPlans(@Param('id', ParseUUIDPipe) id: string, @CurrentCmsActor() actor: CmsActor) {
    const result = await this.alerts.refreshPlans(id);
    await this.audit.record(actor, {
      action: 'plan.refresh',
      entityType: 'plan_price_alert',
      entityId: id,
      after: result,
    });
    return result;
  }
}
