import { CmsActor } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CmsUsersService } from '@modules/cms/cms-users.service';
import { CMS_SUPER, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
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
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CreateCmsUserDto, UpdateCmsUserDto } from '../../dtos/cms/cms-users.dto';

/** CMS accounts. Super admins only. */
@ApiTags('cms')
@Controller('cms/users')
@UseGuards(CmsAuthGuard)
@CmsRoles(...CMS_SUPER)
export class CmsUsersController {
  constructor(private readonly users: CmsUsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body() body: CreateCmsUserDto, @CurrentCmsActor() actor: CmsActor) {
    return this.users.create(body, actor);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateCmsUserDto, @CurrentCmsActor() actor: CmsActor) {
    return this.users.update(id, body, actor);
  }

  @Post(':id/reset-totp')
  @HttpCode(HttpStatus.OK)
  resetTotp(@Param('id', ParseUUIDPipe) id: string, @CurrentCmsActor() actor: CmsActor) {
    return this.users.resetTotp(id, actor);
  }
}
