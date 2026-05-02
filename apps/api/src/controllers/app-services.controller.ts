import { AppServices } from '@modules/app-services/app-services.service';
import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { ZodValidationPipe } from '@shared/pipes/zod-validation.pipe';
import { createMultipleAppServicesSchema } from '@shared/zod-schemas/app-services';
import { CreateMultipleAppServicesDto } from '../dtos/app-services.dto';

@UseGuards(AuthGuard)
@Controller('app-services')
export class AppServicesController {
  constructor(private readonly appServices: AppServices) {}

  @Get()
  async get(@Req() req: AuthenticatedRequest) {
    const services = await this.appServices.getAll();

    return { success: true, services };
  }

  //TODO: remove in future - only for admin
  @Post('bulk')
  createBulk(@Body(new ZodValidationPipe(createMultipleAppServicesSchema)) body: CreateMultipleAppServicesDto) {
    return this.appServices.createMultiple(body);
  }
}
