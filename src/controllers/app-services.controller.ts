import { AppServices } from '@modules/app-services/app-services.service';
import { Controller, Get, Param } from '@nestjs/common';

/** Public reads for the app. Writes moved to the CMS (`/cms/app-services`, Phase B). */
@Controller('app-services')
export class AppServicesController {
  constructor(private readonly appServices: AppServices) {}

  @Get()
  async get() {
    const services = await this.appServices.getAll();

    return { success: true, services };
  }

  @Get(':slug')
  async getServiceBySlug(@Param('slug') slug: string) {
    const service = await this.appServices.getBySlug(slug);

    return { success: true, service };
  }
}
