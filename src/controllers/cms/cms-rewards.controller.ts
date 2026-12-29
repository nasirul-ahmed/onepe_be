import { csvHeaders, paiseToRupeesText, toCsv } from '@modules/back-office/csv';
import { EXPORT_ROW_CAP } from '@modules/back-office/money-records.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { cmsError } from '@modules/cms/cms-errors';
import { CMS_ADMINS, CMS_EDITORS, CMS_SUPER, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { RewardAccountAdminService } from '@modules/rewards/reward-account-admin.service';
import { RewardRefusalsService } from '@modules/rewards/reward-refusals.service';
import { PaidReward, RewardReportsService } from '@modules/rewards/reward-reports.service';
import { RewardsAdminService } from '@modules/rewards/rewards-admin.service';
import { BillersService } from '@modules/services/bills/billers.service';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ErrorCodes } from '@shared/constants/error-codes';
import { SkipSerialization } from '@shared/decorators/skip-serialization.decorator';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import type { FastifyReply } from 'fastify';
import { CmsCustomerActionDto, NumberedPageDto } from '../../dtos/cms/cms-back-office.dto';
import { CmsBillersQueryDto, SwitchBillerDto } from '../../dtos/cms/cms-catalogue.dto';
import {
  CampaignPatchDto,
  CouponCodesDto,
  PrizeDto,
  PrizePatchDto,
  RewardAccountPatchDto,
  RewardReportDto,
  RewardTriggerParam,
} from '../../dtos/cms/cms-rewards.dto';

const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

/** Invite and scratch card settings. Everyone in the CMS can look; only super admins change what is given, because it is money. */
@ApiTags('cms')
@Controller('cms/rewards')
@UseGuards(CmsAuthGuard)
export class CmsRewardsController {
  constructor(
    private readonly rewards: RewardsAdminService,
    private readonly refusals: RewardRefusalsService,
  ) {}

  @Get()
  overview() {
    return this.rewards.overview();
  }

  @Patch('campaigns/:trigger')
  @CmsRoles(...CMS_SUPER)
  updateCampaign(
    @Param(strict) { trigger }: RewardTriggerParam,
    @Body(strict) body: CampaignPatchDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.rewards.updateCampaign(actor, trigger, body);
  }

  @Post('campaigns/:trigger/prizes')
  @CmsRoles(...CMS_SUPER)
  addPrize(
    @Param(strict) { trigger }: RewardTriggerParam,
    @Body(strict) body: PrizeDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.rewards.addPrize(actor, trigger, body);
  }

  @Patch('prizes/:id')
  @CmsRoles(...CMS_SUPER)
  updatePrize(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: PrizePatchDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.rewards.updatePrize(actor, id, body);
  }

  @Post('prizes/:id/codes')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  addCodes(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CouponCodesDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.rewards.addCodes(actor, id, body.codes);
  }

  /** Stops an invite that isn't paid yet. */
  @Post('invites/:id/refuse')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  refuseInvite(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsCustomerActionDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.refusals.refuseInvite(actor, id, body.reason);
  }

  /** Closes a card that isn't scratched yet; its money goes back. */
  @Post('cards/:id/refuse')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  refuseCard(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsCustomerActionDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.refusals.refuseCard(actor, id, body.reason);
  }
}

/**
 * The company money that pays for rewards. Adding or taking out money is a money action, so it needs a second person
 * (cms-money-actions.controller.ts).
 */
@ApiTags('cms')
@Controller('cms/reward-account')
@UseGuards(CmsAuthGuard)
export class CmsRewardAccountController {
  constructor(private readonly account: RewardAccountAdminService) {}

  @Get()
  overview() {
    return this.account.overview();
  }

  /** Every movement, newest first. */
  @Get('entries')
  entries(@Query(strict) { page = 1, limit, asOf }: NumberedPageDto) {
    return this.account.entries({ page, limit, asOf });
  }

  @Patch()
  @CmsRoles(...CMS_SUPER)
  update(@Body(strict) body: RewardAccountPatchDto, @CurrentCmsActor() actor: CmsActor) {
    return this.account.updateSettings(actor, body);
  }
}

const PAID_COLUMNS: { header: string; value: (row: PaidReward) => unknown }[] = [
  { header: 'Time (UTC)', value: (r) => r.paidAt },
  { header: 'Reward', value: (r) => r.trigger },
  { header: 'Customer id', value: (r) => r.userId },
  { header: 'Phone', value: (r) => r.phone },
  { header: 'Amount (₹)', value: (r) => paiseToRupeesText(r.amountPaise) },
  { header: 'Amount (paise)', value: (r) => r.amountPaise },
  { header: 'Transaction reference', value: (r) => r.reference },
];

/** What was given away, to whom, and what it brought. */
@ApiTags('cms')
@Controller('cms/reports/rewards')
@UseGuards(CmsAuthGuard)
export class CmsRewardReportsController {
  constructor(
    private readonly reports: RewardReportsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  report(@Query(strict) query: RewardReportDto) {
    return this.reports.report(query);
  }

  /** Every reward paid in the chosen days. Audited, like the other exports. */
  @Get('export')
  @CmsRoles(...CMS_ADMINS)
  @SkipSerialization()
  async export(
    @Query(strict) query: RewardReportDto,
    @CurrentCmsActor() actor: CmsActor,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { items, isTruncated } = await this.reports.paidRewards(query, EXPORT_ROW_CAP);
    await this.audit.record(actor, {
      action: 'export.rewards',
      entityType: 'export',
      after: { filters: { ...query }, rows: items.length, truncated: isTruncated },
    });
    csvHeaders(reply, 'rewards', isTruncated);
    return toCsv<PaidReward>(items, PAID_COLUMNS);
  }
}

/** One customer's scratch cards and invites. */
@ApiTags('cms')
@Controller('cms/customers/:id/rewards')
@UseGuards(CmsAuthGuard)
export class CmsCustomerRewardsController {
  constructor(private readonly reports: RewardReportsService) {}

  @Get()
  rewards(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.ofCustomer(id);
  }
}

/** Companies on the bill payment screen. The provider decides the list; staff can switch each one off. */
@ApiTags('cms')
@Controller('cms/billers')
@UseGuards(CmsAuthGuard)
export class CmsBillersController {
  constructor(
    private readonly billers: BillersService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list(@Query(strict) query: CmsBillersQueryDto) {
    return this.billers.listAll(query.category);
  }

  @Patch(':id')
  @CmsRoles(...CMS_EDITORS)
  setActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: SwitchBillerDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(actor, 'biller.update', 'biller', async (m) => {
      const change = await this.billers.setActive(id, body.isActive, m);
      if (!change) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND);
      return { result: change.after, entityId: id, ...change };
    });
  }
}
