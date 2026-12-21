import { CacheService } from '@modules/cache/cache.service';
import { DatabaseService, Paginated } from '@modules/database/database.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { BannerPosition } from '@shared/enums/banner.enum';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { CreateBannerDto, UpdateBannerDto } from '../../dtos/banners.dto';
import { Banner } from '../database/entities/banner.entity';

export enum Timeframe {
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
  YEAR = 'year',
}

@Injectable()
export class BannersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cacheService: CacheService,
    private readonly monitoring: MonitoringService,
    @InjectRepository(Banner) private readonly bannerRepository: Repository<Banner>,
  ) {}

  async create(createBannerDto: CreateBannerDto): Promise<Banner> {
    try {
      const banner = this.bannerRepository.create(createBannerDto);
      return await this.bannerRepository.save(banner);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (e) {
      throw new NotValidClientError({
        context: 'BannersService.create',
        code: ErrorCodes.BANNER_CREATION_FAILED,
      });
    }
  }

  async findAll(page: number = 1, limit: number = 10, filters: any = {}): Promise<Paginated<Banner>> {
    const where: any = {};

    if (filters.isActive !== undefined) {
      where.isActive = filters.isActive;
    }
    if (filters.type) {
      where.type = filters.type;
    }
    if (filters.position) {
      where.position = filters.position;
    }

    return this.db.getPaginatedData(this.bannerRepository, { limit, pageNo: page }, where);
  }

  async findOne(id: string): Promise<Banner> {
    const banner = await this.bannerRepository.findOne({ where: { id } });
    if (!banner) {
      throw new NotValidClientError({
        context: 'BannersService.findOne',
        code: ErrorCodes.BANNER_NOT_FOUND,
      });
    }
    return banner;
  }

  async update(id: string, updateBannerDto: UpdateBannerDto): Promise<Banner> {
    const banner = await this.findOne(id);
    Object.assign(banner, updateBannerDto);
    return this.bannerRepository.save(banner);
  }

  async remove(id: string): Promise<void> {
    const banner = await this.findOne(id);

    const result = await this.bannerRepository.delete(id);

    if (result.affected === 0) {
      throw new NotValidClientError({
        context: 'BannersService.remove',
        code: ErrorCodes.BANNER_NOT_FOUND,
      });
    }

    await this.cacheService.delCache(`banners_${banner.position}`);
    await this.cacheService.delCache('banners_all');
  }

  async getActiveBanners(position?: BannerPosition): Promise<Banner[]> {
    const cacheKey = `banners_${position || 'all'}`;
    const cachedBanners = await this.cacheService.getCache<Banner[]>(cacheKey);

    if (cachedBanners) return cachedBanners;

    const where: any = { isActive: true };

    if (position) {
      where.position = position;
    }

    const now = new Date();
    where.startDate = LessThanOrEqual(now);
    where.endDate = MoreThanOrEqual(now);

    const banners = await this.bannerRepository.find({
      where,
      order: { priority: 'DESC' },
    });

    await this.cacheService.setCache({ key: cacheKey, data: banners, expire: 600000 });

    return banners;
  }

  async recordImpression(id: string): Promise<void> {
    const banner = await this.findOne(id);
    banner.recordImpression();
    await this.bannerRepository.save(banner);
  }

  async recordClick(id: string): Promise<void> {
    const banner = await this.findOne(id);
    banner.recordClick();
    await this.bannerRepository.save(banner);
  }

  async getBannerStats(timeframe: Timeframe) {
    const date = new Date();

    // Timeframe.WEEK is default
    let startDate = new Date(date.setDate(date.getDate() - 7));

    switch (timeframe) {
      case Timeframe.DAY:
        startDate = new Date(date.setDate(date.getDate() - 1));
        break;
      case Timeframe.MONTH:
        startDate = new Date(date.setMonth(date.getMonth() - 1));
        break;
      case Timeframe.YEAR:
        startDate = new Date(date.setFullYear(date.getFullYear() - 1));
        break;
    }

    const stats = await this.bannerRepository
      .createQueryBuilder('banner')
      .select('banner.position', 'position')
      .addSelect('SUM(banner.impressions)', 'totalImpressions')
      .addSelect('SUM(banner.clicks)', 'totalClicks')
      .addSelect('AVG(banner.ctr)', 'avgCtr')
      .where('banner.updatedAt >= :startDate', { startDate })
      .groupBy('banner.position')
      .getRawMany();

    return stats;
  }
}
