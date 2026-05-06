import { CacheService } from '@modules/cache/cache.service';
import { SearchItem as SearchItemEntity } from '@modules/database/entities/search-item.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthUser } from '@shared/interfaces/AuthUser';
import { Repository } from 'typeorm';
import { ISearchItem } from './interfaces/ISearchItem';
import { SearchLoader } from './search.loader';

// for now
// export const SEARCH_ITEMS: ISearchItem[] = [
//   {
//     id: 'mobile_recharge',
//     title: 'Mobile Recharge',
//     type: 'service',
//     keywords: ['recharge', 'mobile', 'topup', 'prepaid'],
//     category: 'recharge',
//     priority: 10,
//     route: '/recharge/mobile',
//   },
//   {
//     id: 'electricity_bill',
//     title: 'Electricity Bill Payment',
//     type: 'bill',
//     keywords: ['electricity', 'bill', 'power'],
//     category: 'bill',
//     priority: 8,
//     route: '/bill/electricity',
//   },
// ];

@Injectable()
export class SearchService {
  constructor(
    private readonly loader: SearchLoader,
    private readonly cacheService: CacheService,
    @InjectRepository(SearchItemEntity) private readonly repo: Repository<SearchItemEntity>,
  ) {}

  search(query: string, user?: AuthUser) {
    if (!query?.trim()) return [];

    const fuse = this.loader.getFuse();
    const results = fuse.search(query);

    return results
      .map((r) => {
        let score = 0;

        // base relevance (Fuse score)
        score += (1 - (r.score ?? 0)) * 10;

        // business priority
        score += r.item.priority;

        // category match boost
        if (r.item.category.toLowerCase().includes(query.toLowerCase())) {
          score += 5;
        }

        //TODO: personalization based on user behavior, preferences, etc. For example,
        // if we have user data on last used services, we can boost those items in search results.
        // personalization (example) - will implement later
        // if (user?.extraData?.lastUsed === r.item.id) {
        //   score += 10;
        // }

        return {
          ...r.item,
          finalScore: score,
        };
      })
      .sort((a, b) => b.finalScore - a.finalScore);
  }

  async addSearchItem(data: Partial<ISearchItem>) {
    const item = this.repo.create(data);
    const saved = await this.repo.save(item);

    await this.cacheService.delCache('search:index');

    // Fuse index
    await this.loader.loadIndex();

    return saved;
  }

  async updateSearchItem(id: string, data: Partial<SearchItemEntity>) {
    await this.repo.update(id, data);

    // cache + index refresh
    await this.cacheService.delCache('search:index');
    await this.loader.loadIndex();

    return { success: true };
  }

  async deleteSearchItem(id: string) {
    await this.repo.delete(id);

    await this.cacheService.delCache('search:index');
    await this.loader.loadIndex();

    return { success: true };
  }

  async refreshIndex() {
    await this.loader.loadIndex();
  }
}
