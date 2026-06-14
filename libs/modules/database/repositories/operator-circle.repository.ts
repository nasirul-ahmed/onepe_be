import { CacheService } from '@modules/cache/cache.service';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OperatorCircle } from '../entities/operator-circle.entity';

const CACHE_KEY = 'operator_circles:all';
const CACHE_TTL = 60 * 60 * 24; // 24h — changes only on CMS update

@Injectable()
export class OperatorCircleRepository {
  constructor(
    private readonly cacheService: CacheService,
    @InjectRepository(OperatorCircle) private readonly repo: Repository<OperatorCircle>,
  ) {}

  // Used by PlanSyncService — gets all active combos for monthly sync
  async findAllActive(): Promise<OperatorCircle[]> {
    const cached = await this.cacheService.getCache<OperatorCircle[]>(CACHE_KEY);
    if (cached) return cached;

    const rows = await this.repo.find({
      where: { isActive: true, syncEnabled: true },
      order: { operatorId: 'ASC', circleId: 'ASC' },
    });

    await this.cacheService.setCache({ key: CACHE_KEY, data: rows, expire: CACHE_TTL });
    return rows;
  }

  async findOne(operatorId: string, circleId: string): Promise<OperatorCircle | null> {
    return this.repo.findOne({ where: { operatorId, circleId, isActive: true } });
  }

  // Called by CMS after any update — invalidates cache
  async invalidateCache(): Promise<void> {
    await this.cacheService.delCache(CACHE_KEY);
  }

  async findAll(): Promise<OperatorCircle[]> {
    return this.repo.find({ order: { operatorId: 'ASC', circleId: 'ASC' } });
  }

  async update(id: string, data: Partial<OperatorCircle>): Promise<void> {
    await this.repo.update({ id }, data);
    await this.invalidateCache();
  }

  async create(data: Partial<OperatorCircle>): Promise<OperatorCircle> {
    const saved = await this.repo.save(this.repo.create(data));
    await this.invalidateCache();
    return saved;
  }
}
