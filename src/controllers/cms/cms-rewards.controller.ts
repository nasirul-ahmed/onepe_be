import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { cmsError } from '@modules/cms/cms-errors';
import { CMS_ADMINS, CMS_EDITORS, CMS_SUPER, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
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
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ErrorCodes } from '@shared/constants/error-codes';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { CmsBillersQueryDto, SwitchBillerDto } from '../../dtos/cms/cms-catalogue.dto';
import {
  CampaignPatchDto,
  CouponCodesDto,
  PrizeDto,
  PrizePatchDto,
  RewardTriggerParam,
} from '../../dtos/cms/cms-rewards.dto';

const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

/** Invite and scratch card settings. Everyone in the CMS can look; only super admins change what is given, because it is money. */
@ApiTags('cms')
@Controller('cms/rewards')
@UseGuards(CmsAuthGuard)
export class CmsRewardsController {
  constructor(private readonly rewards: RewardsAdminService) {}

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
