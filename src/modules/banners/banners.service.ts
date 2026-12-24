import { CacheService } from '@modules/cache/cache.service';
import { DatabaseService, Paginated } from '@modules/database/database.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { BannerPosition } from '@shared/enums/banner.enum';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { EntityManager, Repository } from 'typeorm';
import { CreateBannerDto, UpdateBannerDto } from '../../dtos/banners.dto';
import { Banner } from '../database/entities/banner.entity';

@Injectable()
export class BannersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cacheService: CacheService,
    private readonly monitoring: MonitoringService,
    @InjectRepository(Banner) private readonly bannerRepository: Repository<Banner>,
  ) {}

  /** Read-through cache for the app (getActiveBanners) lasts this long, as a backstop to invalidateCache(). */
  private static readonly ACTIVE_CACHE_SECONDS = 600;

  private repo(manager?: EntityManager): Repository<Banner> {
    return manager ? manager.getRepository(Banner) : this.bannerRepository;
  }

  /**
   * Writes (create/update/remove) come only from the CMS, inside its audit transaction (pass its manager), and do not
   * touch the cache themselves: the caller runs invalidateCache() once the transaction has committed.
   */
  async create(createBannerDto: CreateBannerDto, manager?: EntityManager): Promise<Banner> {
    try {
      const banner = this.repo(manager).create(createBannerDto);
      return await this.repo(manager).save(banner);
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

  async findOne(id: string, manager?: EntityManager): Promise<Banner> {
    const banner = await this.repo(manager).findOne({ where: { id } });
    if (!banner) {
      throw new NotValidClientError({
        context: 'BannersService.findOne',
        code: ErrorCodes.BANNER_NOT_FOUND,
      });
    }
    return banner;
  }

  async update(id: string, updateBannerDto: UpdateBannerDto, manager?: EntityManager): Promise<Banner> {
    const banner = await this.findOne(id, manager);
    Object.assign(banner, updateBannerDto);
    return this.repo(manager).save(banner);
  }

  async remove(id: string, manager?: EntityManager): Promise<void> {
    const result = await this.repo(manager).delete(id);

    if (result.affected === 0) {
      throw new NotValidClientError({
        context: 'BannersService.remove',
        code: ErrorCodes.BANNER_NOT_FOUND,
      });
    }
  }

  /** Drops every cached banner list (per position and "all"). Previously only delete did this, so edits stayed cached. */
  async invalidateCache(): Promise<void> {
    await this.cacheService.deleteByPattern('banners_*');
  }

  async getActiveBanners(position?: BannerPosition): Promise<Banner[]> {
    const cacheKey = `banners_${position || 'all'}`;
    const cachedBanners = await this.cacheService.getCache<Banner[]>(cacheKey);

    if (cachedBanners) return cachedBanners;

    const where: any = { isActive: true };

    if (position) {
      where.position = position;
    }

    const banners = await this.bannerRepository.find({
      where,
      order: { priority: 'DESC' },
    });

    await this.cacheService.setCache({ key: cacheKey, data: banners, expire: BannersService.ACTIVE_CACHE_SECONDS });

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

  /**
   * Impressions, clicks and CTR per position, from each banner's running `stats` counters. The table keeps no
   * timestamps, so this is all-time; the old timeframe version queried columns that do not exist.
   */
  async getBannerStats() {
    const rows: { position: string; banners: string; impressions: string | null; clicks: string | null }[] =
      await this.bannerRepository
        .createQueryBuilder('banner')
        .select('banner.position', 'position')
        .addSelect('COUNT(*)', 'banners')
        .addSelect(`SUM((banner.stats->>'impressions')::bigint)`, 'impressions')
        .addSelect(`SUM((banner.stats->>'clicks')::bigint)`, 'clicks')
        .groupBy('banner.position')
        .getRawMany();

    return rows.map((r) => {
      const impressions = Number(r.impressions ?? 0);
      const clicks = Number(r.clicks ?? 0);
      return {
        position: r.position,
        banners: Number(r.banners),
        impressions,
        clicks,
        ctr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
      };
    });
  }
}
