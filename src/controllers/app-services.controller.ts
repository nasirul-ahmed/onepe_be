import { AppServices } from '@modules/app-services/app-services.service';
import { Body, Controller, Get, Param, ParseArrayPipe, Post, Req, UseGuards } from '@nestjs/common';
import { IsInternalOnly } from '@shared/decorators/internal-only.decorator';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { validationExceptionFactory } from '@shared/pipes/validation.pipe';
import { CreateAppServiceDto } from '../dtos/app-services.dto';

@UseGuards(AuthGuard)
@Controller('app-services')
export class AppServicesController {
  constructor(private readonly appServices: AppServices) {}

  @Get()
  async get() {
    const services = await this.appServices.getAll();

    return { success: true, services };
  }

  @Get(':slug')
  async getServiceBySlug(@Req() req: AuthenticatedRequest, @Param('slug') slug: string) {
    const service = await this.appServices.getBySlug(slug);

    return { success: true, service };
  }

  // Admin-only seeding route: writes straight into app_services.
  @Post('bulk')
  @IsAuthenticated(true)
  @IsInternalOnly(true)
  createBulk(
    // The body is a top-level array, which the global ValidationPipe skips; ParseArrayPipe validates each item.
    // whitelist strips unknown fields because the items are passed to repository.create().
    @Body(
      new ParseArrayPipe({ items: CreateAppServiceDto, whitelist: true, exceptionFactory: validationExceptionFactory }),
    )
    body: CreateAppServiceDto[],
  ) {
    return this.appServices.createMultiple(body);
  }
}
