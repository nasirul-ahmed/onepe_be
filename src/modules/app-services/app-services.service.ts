import { CacheService } from '@modules/cache/cache.service';
import { AppService } from '@modules/database/entities/app-service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { EntityManager, Repository } from 'typeorm';

@Injectable()
export class AppServices {
  private CACHE_KEY = 'app:services';

  constructor(
    private readonly cacheService: CacheService,
    private readonly monitoring: MonitoringService,
    @InjectRepository(AppService) private readonly appServiceRepository: Repository<AppService>,
  ) {}

  private repo(manager?: EntityManager): Repository<AppService> {
    return manager ? manager.getRepository(AppService) : this.appServiceRepository;
  }

  /**
   * Writes come only from the CMS, inside its audit transaction (pass its manager). They do not touch the cache:
   * the caller runs invalidateCache() after the commit.
   */
  async createMultiple(
    data: Partial<AppService>[],
    manager?: EntityManager,
  ): Promise<{ count: number; items: AppService[] }> {
    const slugs = data.map((s) => s.slug);

    // Duplicates inside the request itself (the DTO validates each item, not the whole array).
    const duplicateInRequest = slugs.find((slug, index) => slugs.indexOf(slug) !== index);
    if (duplicateInRequest) {
      throw new NotValidClientError({
        context: this,
        message: `Duplicate slug in request: ${duplicateInRequest}`,
        code: ErrorCodes.DUPLICATE_SLUG,
      });
    }

    const existing = await this.repo(manager).find({
      where: slugs.map((slug) => ({ slug })),
      select: ['slug'],
    });

    if (existing.length > 0) {
      this.monitoring.error('Duplicate slugs found', { context: 'createBulk' });
      throw new NotValidClientError({
        context: this,
        message: 'Duplicate slugs found',
        code: ErrorCodes.DUPLICATE_SLUG,
      });
    }

    const entities = this.repo(manager).create(data);

    const saved = await this.repo(manager).save(entities);

    return {
      count: saved.length,
      items: saved,
    };
  }

  /** Every service, active or not, for the CMS list. Not cached. */
  listAll(): Promise<AppService[]> {
    return this.appServiceRepository.find({ order: { displayOrder: 'ASC', name: 'ASC' } });
  }

  findById(id: string, manager?: EntityManager): Promise<AppService | null> {
    return this.repo(manager).findOne({ where: { id } });
  }

  async getAll(): Promise<AppService[]> {
    const cached = await this.cacheService.getCache<AppService[]>(this.CACHE_KEY);

    if (cached) return cached;

    const services = await this.appServiceRepository.find({
      where: { isActive: true },
      order: { displayOrder: 'ASC' },
    });

    await this.cacheService.setCache<AppService[]>({
      key: this.CACHE_KEY,
      data: services,
      expire: 0,
    });

    return services;
  }

  async getBySlug(slug: string): Promise<AppService | null> {
    const key = `${this.CACHE_KEY}:${slug}`;
    const cached = await this.cacheService.getCache<AppService>(key);

    if (cached) return cached;

    const service = await this.appServiceRepository.findOne({ where: { slug } });

    await this.cacheService.setCache({ key, data: service, expire: 0 });
    return service;
  }

  async update(id: string, data: Partial<AppService>, manager?: EntityManager): Promise<AppService | null> {
    const existing = await this.findById(id, manager);
    if (!existing) return null;
    if (data.slug && data.slug !== existing.slug && (await this.repo(manager).exist({ where: { slug: data.slug } }))) {
      throw new NotValidClientError({
        context: this,
        message: `Slug already used: ${data.slug}`,
        code: ErrorCodes.DUPLICATE_SLUG,
      });
    }
    return this.repo(manager).save(Object.assign(existing, data));
  }

  /** The list key and every per-slug key. The list key used to be missed, so the app kept the old list forever. */
  async invalidateCache(): Promise<void> {
    await this.cacheService.delCache(this.CACHE_KEY);
    await this.cacheService.deleteByPattern(`${this.CACHE_KEY}:*`);
  }
}
