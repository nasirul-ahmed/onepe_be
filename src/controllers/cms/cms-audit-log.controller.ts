import { CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CMS_SUPER, CmsRoles } from '@modules/cms/cms.decorators';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CmsAuditQueryDto } from '../../dtos/cms/cms-catalogue.dto';

/** Read-only. There is deliberately no write route; the table also rejects UPDATE/DELETE. */
@ApiTags('cms')
@Controller('cms/audit-log')
@UseGuards(CmsAuthGuard)
@CmsRoles(...CMS_SUPER)
export class CmsAuditLogController {
  constructor(private readonly audit: CmsAuditService) {}

  @Get()
  list(@Query() query: CmsAuditQueryDto) {
    return this.audit.list(query);
  }
}
