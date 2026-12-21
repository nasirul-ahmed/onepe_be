import { BannersService, Timeframe } from '@modules/banners/banners.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsInternalOnly } from '@shared/decorators/internal-only.decorator';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { BannerPosition } from '@shared/enums/banner.enum';
import { AuthGuard } from '@shared/guards/auth.guard';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { BannerListQueryDto, CreateBannerDto, UpdateBannerDto } from '../dtos/banners.dto';

/**
 * Reads stay open to any caller (banners render in the app shell). Every write and the stats summary
 * require an authenticated CMS user: `@IsInternalOnly(true)` is enforced by AuthGuard against
 * `user.isAdmin` (role === UserRole.CMS).
 */
@Controller('banners')
@UseGuards(AuthGuard)
export class BannerController {
  constructor(private readonly bannerService: BannersService) {}

  @Post()
  @IsAuthenticated(true)
  @IsInternalOnly(true)
  // whitelist strips unknown fields: the body is passed to bannerRepository.create().
  async createBanner(@Body(createValidationPipe({ whitelist: true })) body: CreateBannerDto) {
    return this.bannerService.create(body);
  }

  @Get()
  async getAllBanners(@Query() query: BannerListQueryDto) {
    const { page, limit, isActive, type, position } = query;
    const filters: { isActive?: boolean; type?: string; position?: BannerPosition } = {};

    if (isActive !== undefined) filters.isActive = isActive;
    if (type) filters.type = type;
    if (position) filters.position = position;

    return this.bannerService.findAll(page, limit, filters);
  }

  @Get(':id')
  async getBanner(@Param('id') id: string) {
    return this.bannerService.findOne(id);
  }

  @Patch(':id')
  @IsAuthenticated(true)
  @IsInternalOnly(true)
  async updateBanner(
    @Param('id') id: string,
    @Body(createValidationPipe({ whitelist: true }))
    body: UpdateBannerDto,
  ) {
    return this.bannerService.update(id, body);
  }

  @Delete(':id')
  @IsAuthenticated(true)
  @IsInternalOnly(true)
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
  @IsAuthenticated(true)
  @IsInternalOnly(true)
  async getStats(@Query('timeframe') timeframe: Timeframe = Timeframe.WEEK) {
    return this.bannerService.getBannerStats(timeframe);
  }
}
