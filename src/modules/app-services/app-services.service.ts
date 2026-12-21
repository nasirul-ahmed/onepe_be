import { CacheService } from '@modules/cache/cache.service';
import { AppService } from '@modules/database/entities/app-service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { Repository } from 'typeorm';

@Injectable()
export class AppServices {
  private CACHE_KEY = 'app:services';

  constructor(
    private readonly cacheService: CacheService,
    private readonly monitoring: MonitoringService,
    @InjectRepository(AppService) private readonly appServiceRepository: Repository<AppService>,
  ) {}

  async createMultiple(data: Partial<AppService>[]): Promise<{ count: number; items: AppService[] }> {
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

    const existing = await this.appServiceRepository.find({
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

    const entities = this.appServiceRepository.create(data);

    const saved = await this.appServiceRepository.save(entities);

    await this.invalidateCache();

    return {
      count: saved.length,
      items: saved,
    };
  }

  async create(data: Partial<AppService>) {
    const service = this.appServiceRepository.create(data);
    const saved = await this.appServiceRepository.save(service);

    await this.invalidateCache();

    return saved;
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

  async update(id: string, data: Partial<AppService>) {
    await this.appServiceRepository.update(id, data);
    await this.invalidateCache();
  }

  async deactivate(id: string) {
    await this.appServiceRepository.update(id, { isActive: false });
    await this.invalidateCache();
  }

  private async invalidateCache() {
    // delete all cache related to app services
    await this.cacheService.deleteByPattern(`${this.CACHE_KEY}:*`);
  }
}
