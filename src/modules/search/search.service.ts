import { CacheService } from '@modules/cache/cache.service';
import { SearchItem as SearchItemEntity } from '@modules/database/entities/search-item.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthUser } from '@shared/interfaces/AuthUser';
import { EntityManager, Repository } from 'typeorm';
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

  private repoFor(manager?: EntityManager): Repository<SearchItemEntity> {
    return manager ? manager.getRepository(SearchItemEntity) : this.repo;
  }

  /** Every indexed item, for the CMS list. */
  listAll(): Promise<SearchItemEntity[]> {
    return this.repo.find({ order: { priority: 'DESC', title: 'ASC' } });
  }

  findById(id: string, manager?: EntityManager): Promise<SearchItemEntity | null> {
    return this.repoFor(manager).findOne({ where: { id } });
  }

  /**
   * Writes come only from the CMS, inside its audit transaction (pass its manager). The caller runs refreshIndex()
   * after the commit. The Fuse index is per process: other instances pick the change up when their index reloads.
   */
  async addSearchItem(data: Partial<ISearchItem> & { id: string }, manager?: EntityManager) {
    return this.repoFor(manager).save(this.repoFor(manager).create(data));
  }

  async updateSearchItem(id: string, data: Partial<SearchItemEntity>, manager?: EntityManager) {
    const existing = await this.findById(id, manager);
    if (!existing) return null;
    return this.repoFor(manager).save(Object.assign(existing, data, { id }));
  }

  async deleteSearchItem(id: string, manager?: EntityManager): Promise<boolean> {
    const result = await this.repoFor(manager).delete(id);
    return !!result.affected;
  }

  /** Drops the cached item list and rebuilds this process's Fuse index. */
  async refreshIndex() {
    await this.cacheService.delCache('search:index');
    await this.loader.loadIndex();
  }
}
