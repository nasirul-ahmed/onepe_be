import { BannersService } from '@modules/banners/banners.service';
import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { BannerPosition } from '@shared/enums/banner.enum';
import { BannerListQueryDto } from '../dtos/banners.dto';

/**
 * Public banner reads and tracking for the app. Banner writes and stats moved to the CMS (`/cms/banners`, Phase B);
 * the app's customer tokens can no longer reach them.
 */
@Controller('banners')
export class BannerController {
  constructor(private readonly bannerService: BannersService) {}

  @Get()
  async getAllBanners(@Query() query: BannerListQueryDto) {
    const { page, limit, isActive, type, position } = query;
    const filters: { isActive?: boolean; type?: string; position?: BannerPosition } = {};

    if (isActive !== undefined) filters.isActive = isActive;
    if (type) filters.type = type;
    if (position) filters.position = position;

    return this.bannerService.findAll(page, limit, filters);
  }

  @Get('active/list')
  async getActiveBanners(@Query('position') position?: BannerPosition) {
    return this.bannerService.getActiveBanners(position);
  }

  @Get(':id')
  async getBanner(@Param('id') id: string) {
    return this.bannerService.findOne(id);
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
}
