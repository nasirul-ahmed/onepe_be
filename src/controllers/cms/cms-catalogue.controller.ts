import { AppServices } from '@modules/app-services/app-services.service';
import { BannersService } from '@modules/banners/banners.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { cmsError } from '@modules/cms/cms-errors';
import { CMS_EDITORS, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { SearchService } from '@modules/search/search.service';
import { ServiceOrderService } from '@modules/service-order/service-order.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseArrayPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ErrorCodes } from '@shared/constants';
import { createValidationPipe, validationExceptionFactory } from '@shared/pipes/validation.pipe';
import { CreateAppServiceDto } from '../../dtos/app-services.dto';
import { BannerListQueryDto, CreateBannerDto, UpdateBannerDto } from '../../dtos/banners.dto';
import { CreateSearchItemDto, UpdateAppServiceDto, UpdateSearchItemDto } from '../../dtos/cms/cms-catalogue.dto';

const notFound = () => cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND);
/** whitelist: bodies are passed to repository.create()/save(), so unknown fields must be stripped. */
const strict = createValidationPipe({ whitelist: true });

/**
 * App content the CMS edits: banners, the services grid and the search index. Reads are open to every CMS role,
 * writes to editors and up. Every write runs with its audit row in one transaction (CmsAuditService.audited), and the
 * app-facing caches are cleared only after the commit.
 */
@ApiTags('cms')
@Controller('cms/banners')
@UseGuards(CmsAuthGuard)
export class CmsBannersController {
  constructor(
    private readonly banners: BannersService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list(@Query() query: BannerListQueryDto) {
    const { page, limit, isActive, position } = query;
    return this.banners.findAll(page, limit, {
      ...(isActive !== undefined ? { isActive } : {}),
      ...(position ? { position } : {}),
    });
  }

  @Get('stats')
  stats() {
    return this.banners.getBannerStats();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.banners.findOne(id);
  }

  @Post()
  @CmsRoles(...CMS_EDITORS)
  create(@Body(strict) body: CreateBannerDto, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(
      actor,
      'banner.create',
      'banner',
      async (m) => {
        const saved = await this.banners.create(body, m);
        return { result: saved, entityId: saved.id, after: saved };
      },
      () => this.banners.invalidateCache(),
    );
  }

  @Patch(':id')
  @CmsRoles(...CMS_EDITORS)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: UpdateBannerDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(
      actor,
      'banner.update',
      'banner',
      async (m) => {
        const before = structuredClone(await this.banners.findOne(id, m));
        const saved = await this.banners.update(id, body, m);
        return { result: saved, entityId: id, before, after: saved };
      },
      () => this.banners.invalidateCache(),
    );
  }

  @Delete(':id')
  @CmsRoles(...CMS_EDITORS)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(
      actor,
      'banner.delete',
      'banner',
      async (m) => {
        const before = await this.banners.findOne(id, m);
        await this.banners.remove(id, m);
        return { result: { success: true }, entityId: id, before };
      },
      () => this.banners.invalidateCache(),
    );
  }
}

@ApiTags('cms')
@Controller('cms/app-services')
@UseGuards(CmsAuthGuard)
export class CmsAppServicesController {
  constructor(
    private readonly services: AppServices,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list() {
    return this.services.listAll();
  }

  @Post()
  @CmsRoles(...CMS_EDITORS)
  create(@Body(strict) body: CreateAppServiceDto, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(
      actor,
      'app_service.create',
      'app_service',
      async (m) => {
        const { items } = await this.services.createMultiple([body], m);
        return { result: items[0], entityId: items[0].id, after: items[0] };
      },
      () => this.services.invalidateCache(),
    );
  }

  /** Import many at once (e.g. the app's built-in list). All or nothing; slugs must be new. */
  @Post('bulk')
  @CmsRoles(...CMS_EDITORS)
  bulk(
    // A top-level array, which the global ValidationPipe skips; ParseArrayPipe validates each item.
    @Body(
      new ParseArrayPipe({ items: CreateAppServiceDto, whitelist: true, exceptionFactory: validationExceptionFactory }),
    )
    body: CreateAppServiceDto[],
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(
      actor,
      'app_service.bulk_create',
      'app_service',
      async (m) => {
        const result = await this.services.createMultiple(body, m);
        return { result, after: { count: result.count, slugs: result.items.map((i) => i.slug) } };
      },
      () => this.services.invalidateCache(),
    );
  }

  @Patch(':id')
  @CmsRoles(...CMS_EDITORS)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: UpdateAppServiceDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(
      actor,
      'app_service.update',
      'app_service',
      async (m) => {
        const before = structuredClone(await this.services.findById(id, m));
        if (!before) throw notFound();
        const saved = await this.services.update(id, body, m);
        return { result: saved, entityId: id, before, after: saved };
      },
      () => this.services.invalidateCache(),
    );
  }
}

@ApiTags('cms')
@Controller('cms/search-items')
@UseGuards(CmsAuthGuard)
export class CmsSearchItemsController {
  constructor(
    private readonly search: SearchService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list() {
    return this.search.listAll();
  }

  @Post()
  @CmsRoles(...CMS_EDITORS)
  create(@Body(strict) body: CreateSearchItemDto, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(
      actor,
      'search_item.create',
      'search_item',
      async (m) => {
        if (await this.search.findById(body.id, m)) {
          throw cmsError(ErrorCodes.DUPLICATE_SLUG, HttpStatus.CONFLICT, `Search item id already used: ${body.id}`);
        }
        const saved = await this.search.addSearchItem({ priority: 0, ...body }, m);
        return { result: saved, entityId: saved.id, after: saved };
      },
      () => this.search.refreshIndex(),
    );
  }

  @Patch(':id')
  @CmsRoles(...CMS_EDITORS)
  update(@Param('id') id: string, @Body(strict) body: UpdateSearchItemDto, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(
      actor,
      'search_item.update',
      'search_item',
      async (m) => {
        const before = structuredClone(await this.search.findById(id, m));
        if (!before) throw notFound();
        const saved = await this.search.updateSearchItem(id, body, m);
        return { result: saved, entityId: id, before, after: saved };
      },
      () => this.search.refreshIndex(),
    );
  }

  @Delete(':id')
  @CmsRoles(...CMS_EDITORS)
  remove(@Param('id') id: string, @CurrentCmsActor() actor: CmsActor) {
    return this.audit.audited(
      actor,
      'search_item.delete',
      'search_item',
      async (m) => {
        const before = await this.search.findById(id, m);
        if (!before) throw notFound();
        await this.search.deleteSearchItem(id, m);
        return { result: { success: true }, entityId: id, before };
      },
      () => this.search.refreshIndex(),
    );
  }
}

/** Recharge provider health. Any CMS role. */
@ApiTags('cms')
@Controller('cms/provider-stats')
@UseGuards(CmsAuthGuard)
export class CmsProviderStatsController {
  constructor(private readonly orders: ServiceOrderService) {}

  @Get()
  stats() {
    return this.orders.getProviderStats();
  }
}
