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

  async getAll() {
    const cached = await this.cacheService.getCache(this.CACHE_KEY);
    
    console.log({cached})

    if (cached) return cached;

    const services = await this.appServiceRepository.find({
      where: { isActive: true },
      order: { displayOrder: 'ASC' },
    });

    await this.cacheService.setCache({
      key: this.CACHE_KEY,
      data: services,
      expire: 0,
    });

    return services;
  }

  getBySlug(slug: string) {
    return this.appServiceRepository.findOne({ where: { slug } });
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
    await this.cacheService.delCache(this.CACHE_KEY);
  }
}
