import { BankChecksService } from '@modules/back-office/bank-checks.service';
import { CmsActor } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CMS_ADMINS, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CMSRole } from '@shared/enums/cms-enums';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { CmsBankCheckCorrectDto, CmsBankCheckRecordDto, CmsDayDto } from '../../dtos/cms/cms-back-office.dto';

const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

/**
 * Back office BO4 (docs/plan-cms-back-office-lean.md, D7): the daily bank check. The company's bank balance is for
 * super admins and admins only; a recorded check is corrected by a super admin, audited. Moves no money.
 */
@ApiTags('cms')
@Controller('cms/bank-checks')
@UseGuards(CmsAuthGuard)
@CmsRoles(...CMS_ADMINS)
export class CmsBankChecksController {
  constructor(private readonly checks: BankChecksService) {}

  /** The last 30 days, newest first, each checked / short / not checked / not checkable. */
  @Get('history')
  history() {
    return this.checks.history();
  }

  @Get('day')
  day(@Query(strict) query: CmsDayDto) {
    return this.checks.day(query.date);
  }

  @Post()
  record(@Body(strict) body: CmsBankCheckRecordDto, @CurrentCmsActor() actor: CmsActor) {
    return this.checks.record(actor, body);
  }

  @Patch(':date')
  @CmsRoles(CMSRole.SUPER_ADMIN)
  correct(
    @Param(strict) params: CmsDayDto,
    @Body(strict) body: CmsBankCheckCorrectDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.checks.correct(actor, params.date, body);
  }
}
