import { BannersService, Timeframe } from '@modules/banners/banners.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { BannerPosition } from '@shared/enums/banner.enum';
import { AuthGuard } from '@shared/guards/auth.guard';
import { ZodValidationPipe } from '@shared/pipes/zod-validation.pipe';
import {
  CreateBannerDto,
  createBannerSchema,
  UpdateBannerDto,
  updateBannerSchema,
} from '../zod-schemas/banners.zod-schema';

@Controller('banners')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class BannerController {
  constructor(private readonly bannerService: BannersService) {}

  @Post()
  async createBanner(
    @Body(new ZodValidationPipe(createBannerSchema))
    body: CreateBannerDto,
  ) {
    return this.bannerService.create(body);
  }

  @Get()
  async getAllBanners(
    @Query('page') page = 1,
    @Query('limit') limit = 10,
    @Query('isActive') isActive?: boolean,
    @Query('type') type?: string,
    @Query('position') position?: BannerPosition,
  ) {
    const filters: any = {};

    if (isActive !== undefined) filters.isActive = isActive;
    if (type) filters.type = type;
    if (position) filters.position = position;

    return this.bannerService.findAll(Number(page), Number(limit), filters);
  }

  @Get(':id')
  async getBanner(@Param('id') id: string) {
    return this.bannerService.findOne(id);
  }

  @Patch(':id')
  async updateBanner(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateBannerSchema))
    body: UpdateBannerDto,
  ) {
    return this.bannerService.update(id, body);
  }

  @Delete(':id')
  async deleteBanner(@Param('id') id: string) {
    return this.bannerService.remove(id);
  }

  @Get('active/list')
  async getActiveBanners(@Query('position') position?: BannerPosition) {
    return this.bannerService.getActiveBanners(position);
  }

  @Post(':id/impression')
  async recordImpression(@Param('id') id: string) {
    await this.bannerService.recordImpression(id);
    return { success: true };
  }

  @Post(':id/click')
  async recordClick(@Param('id') id: string) {
    await this.bannerService.recordClick(id);
    return { success: true };
  }

  @Get('stats/summary')
  async getStats(@Query('timeframe') timeframe: Timeframe = Timeframe.WEEK) {
    return this.bannerService.getBannerStats(timeframe);
  }
}
