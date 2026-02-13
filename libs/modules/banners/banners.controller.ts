import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CMSAdmin } from '@shared/decorators/auth.decorator';
import { Public } from '@shared/decorators/public.decorator';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { BannerPosition, BannerType } from '@shared/enums/banner.enum';
import { CMSAuthGuard } from '@shared/guards/cms-auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { BannersService, Timeframe } from './banners.service';
import { CreateBannerDto } from './dtos/create-banner.dto';
import { Banner } from '../database/entities/banner.entity';

@ApiTags('Banners')
@Controller('banners')
export class BannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Post()
  @UseGuards(CMSAuthGuard)
  @CMSAdmin()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new banner' })
  @ApiResponse({ status: 201, description: 'Banner created successfully', type: Banner })
  async create(@Request() req: AuthenticatedRequest, @Body() createBannerDto: CreateBannerDto) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }

    // Set createdBy field
    createBannerDto.createdBy = req.authUser.id;
    return this.bannersService.create(createBannerDto);
  }

  @Get()
  @UseGuards(CMSAuthGuard)
  @CMSAdmin()
  @ApiOperation({ summary: 'Get all banners with pagination' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'isActive', required: false, type: Boolean })
  @ApiQuery({ name: 'position', required: false, enum: BannerPosition })
  @ApiQuery({ name: 'type', required: false, enum: BannerType })
  @ApiResponse({ status: 200, description: 'List of banners', type: PaginatedResponseDto<Banner> })
  async findAll(
    @Query('page') page = 1,
    @Query('limit') limit = 10,
    @Query('isActive') isActive?: boolean,
    @Query('type') type?: BannerType,
  ) {
    const filters: any = {};

    if (isActive !== undefined) {
      filters.isActive = isActive;
    }
    if (type) {
      filters.type = type;
    }

    return this.bannersService.findAll(page, limit, filters);
  }

  @Get('active')
  @Public()
  @ApiOperation({ summary: 'Get active banners for display' })
  @ApiQuery({ name: 'position', required: false, enum: BannerPosition })
  @ApiResponse({ status: 200, description: 'List of active banners', type: [Banner] })
  async getActiveBanners(@Query('position') position?: BannerPosition) {
    return this.bannersService.getActiveBanners(position);
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'Get a banner by ID' })
  @ApiResponse({ status: 200, description: 'Banner details', type: Banner })
  async findOne(@Param('id') id: string) {
    return this.bannersService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(CMSAuthGuard)
  @CMSAdmin()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a banner' })
  @ApiResponse({ status: 200, description: 'Banner updated successfully', type: Banner })
  async update(
    @Param('id') id: string,
    @Request() req: AuthenticatedRequest,
    @Body() updateBannerDto: CreateBannerDto,
  ) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }

    // Set updatedBy field
    updateBannerDto.updatedBy = req.authUser.id;
    return this.bannersService.update(id, updateBannerDto);
  }

  @Delete(':id')
  @UseGuards(CMSAuthGuard)
  @CMSAdmin()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a banner' })
  @ApiResponse({ status: 200, description: 'Banner deleted successfully' })
  async remove(@Param('id') id: string) {
    return this.bannersService.remove(id);
  }

  @Post(':id/impression')
  @Public()
  @ApiOperation({ summary: 'Record a banner impression' })
  @ApiResponse({ status: 200, description: 'Impression recorded successfully' })
  async recordImpression(@Param('id') id: string) {
    await this.bannersService.recordImpression(id);
    return { message: 'Impression recorded successfully' };
  }

  @Post(':id/click')
  @Public()
  @ApiOperation({ summary: 'Record a banner click' })
  @ApiResponse({ status: 200, description: 'Click recorded successfully' })
  async recordClick(@Param('id') id: string) {
    await this.bannersService.recordClick(id);
    return { message: 'Click recorded successfully' };
  }

  @Get('stats/performance')
  @UseGuards(CMSAuthGuard)
  @CMSAdmin()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get banner performance statistics' })
  @ApiQuery({ name: 'timeframe', required: false, enum: Timeframe })
  @ApiResponse({ status: 200, description: 'Banner performance statistics' })
  async getBannerStats(@Query('timeframe') timeframe: Timeframe = Timeframe.WEEK) {
    return this.bannersService.getBannerStats(timeframe);
  }
}
