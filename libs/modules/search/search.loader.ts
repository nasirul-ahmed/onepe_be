import { CacheService } from '@modules/cache/cache.service';
import { SearchItem as SearchItemEntity } from '@modules/database/entities/search-item.entity';
import { MonitoringService } from '@monitoring';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Fuse from 'fuse.js';
import { Repository } from 'typeorm';

@Injectable()
export class SearchLoader implements OnModuleInit {
  private fuse: Fuse<SearchItemEntity>;

  constructor(
    private readonly monitoring: MonitoringService,
    private readonly cacheService: CacheService,
    @InjectRepository(SearchItemEntity) private searchItemRepository: Repository<SearchItemEntity>,
  ) {}

  async onModuleInit() {
    await this.loadIndex();
  }

  async loadIndex() {
    const cacheKey = 'search:index';
    const cached = await this.cacheService.getCache<SearchItemEntity[]>(cacheKey);

    let items: SearchItemEntity[];

    if (cached) {
      items = cached;
    } else {
      items = await this.searchItemRepository.find();
      await this.cacheService.setCache({ key: cacheKey, data: items, expire: 3600 });
    }

    // Fuse index
    this.fuse = new Fuse(items, {
      keys: [
        { name: 'title', weight: 0.5 },
        { name: 'keywords', weight: 0.3 },
        { name: 'category', weight: 0.2 },
      ],
      threshold: 0.3,
      includeScore: true,
    });
  }

  getFuse() {
    return this.fuse;
  }
}
