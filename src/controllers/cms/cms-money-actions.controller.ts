import { MoneyActionsService } from '@modules/back-office/money-actions.service';
import { OwnerAlertsService } from '@modules/back-office/owner-alerts.service';
import { WorkQueuesService } from '@modules/back-office/work-queues.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CMS_ADMINS, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CMSRole } from '@shared/enums/cms-enums';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { IsString, Matches } from 'class-validator';
import {
  CmsAlertsQueryDto,
  CmsFlaggedTopupsQueryDto,
  CmsMoneyActionDecisionDto,
  CmsMoneyActionRejectDto,
  CmsMoneyActionRequestDto,
  CmsMoneyActionsQueryDto,
  CmsTopupReviewDto,
} from '../../dtos/cms/cms-back-office.dto';

const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

class OrderIdParam {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/, { message: 'id is not a recharge id' })
  id: string;
}

/**
 * Back office BO3 (docs/plan-cms-back-office-lean.md): manual money actions need two people (D1). Super admins and
 * admins ask, approve, reject and withdraw; every role can read. Nothing here calls a provider inside a transaction.
 */
@ApiTags('cms')
@Controller('cms/money-actions')
@UseGuards(CmsAuthGuard)
export class CmsMoneyActionsController {
  constructor(private readonly actions: MoneyActionsService) {}

  @Get()
  list(@Query(strict) query: CmsMoneyActionsQueryDto, @CurrentCmsActor() actor: CmsActor) {
    return this.actions.list(
      { status: query.status, makerId: query.mine ? (actor.id ?? undefined) : undefined, targetId: query.targetId },
      query.limit,
      query.cursor,
    );
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.actions.get(id);
  }

  /** Ask for a money action. It runs only when someone else approves it. */
  @Post()
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  request(@Body(strict) body: CmsMoneyActionRequestDto, @CurrentCmsActor() actor: CmsActor) {
    return this.actions.request(actor, body);
  }

  /** Approve and run it, in one transaction. A refused run comes back with status `failed` and the reason. */
  @Post(':id/approve')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsMoneyActionDecisionDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.actions.approve(actor, id, body.note);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsMoneyActionRejectDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.actions.reject(actor, id, body.note);
  }

  /** The person who asked withdraws the request. */
  @Post(':id/cancel')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentCmsActor() actor: CmsActor) {
    return this.actions.cancel(actor, id);
  }
}

@ApiTags('cms')
@Controller('cms/recharges')
@UseGuards(CmsAuthGuard)
export class CmsRechargeQueueController {
  constructor(private readonly queues: WorkQueuesService) {}

  /** Open recharges (initiated, processing, pending, parked), oldest first. */
  @Get('pending')
  pending() {
    return this.queues.pendingRecharges();
  }

  /** Ask the provider now; a definite answer settles the recharge through the normal path. */
  @Post(':id/check-status')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  checkStatus(@Param(strict) params: OrderIdParam, @CurrentCmsActor() actor: CmsActor) {
    return this.queues.checkStatus(actor, params.id);
  }
}

@ApiTags('cms')
@Controller('cms/topups')
@UseGuards(CmsAuthGuard)
export class CmsFlaggedTopupsController {
  constructor(
    private readonly queues: WorkQueuesService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get('flagged')
  flagged(@Query(strict) query: CmsFlaggedTopupsQueryDto) {
    return this.queues.flaggedTopups(query.state ?? 'open', query.limit, query.cursor);
  }

  /** Mark a flagged top-up as looked at, with a note. Moves no money. */
  @Post(':id/review')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsTopupReviewDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(actor, 'topup.review', 'topup', (m) => this.queues.reviewTopup(actor, id, body.note, m));
  }
}

/** The owner's "needs your attention" list (D4): super admins only. */
@ApiTags('cms')
@Controller('cms/alerts')
@UseGuards(CmsAuthGuard)
@CmsRoles(CMSRole.SUPER_ADMIN)
export class CmsAlertsController {
  constructor(
    private readonly alerts: OwnerAlertsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list(@Query(strict) query: CmsAlertsQueryDto) {
    return this.alerts.list(query.unseenOnly ?? false, query.limit, query.cursor);
  }

  @Get('count')
  async count() {
    return { unseen: await this.alerts.unseenCount() };
  }

  @Post('seen-all')
  @HttpCode(200)
  seenAll(@CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(actor, 'alert.seen_all', 'alert', async (m) => {
      const changed = await this.alerts.markSeen(m, actor, 'all');
      return { result: { changed }, after: { changed } };
    });
  }

  @Post(':id/seen')
  @HttpCode(200)
  seen(@Param('id', ParseUUIDPipe) id: string, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(actor, 'alert.seen', 'alert', async (m) => {
      const changed = await this.alerts.markSeen(m, actor, id);
      return { result: { changed }, entityId: id };
    });
  }
}
