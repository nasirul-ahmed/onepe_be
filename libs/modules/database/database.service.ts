import { Injectable } from '@nestjs/common';
import { FindManyOptions, Repository } from 'typeorm';

export enum SortDir {
  ASC = 'ASC',
  DESC = 'DESC',
}

export type SortOffsetLimitArgs = {
  limit: number;
  pageNo: number;
  sortKey?: string;
  sortDir?: SortDir;
  skipPagination?: boolean;
};

export type Paginated<T> = {
  items: T[];
  totalItems: number;
  totalPages: number;
  morePages: boolean;
};

@Injectable()
export class DatabaseService {
  constructor() {}

  async getPaginatedData<TEntity>(
    repo: Repository<TEntity>,
    sortOffsetLimit: SortOffsetLimitArgs,
    where: FindManyOptions<TEntity>['where'] = {},
  ): Promise<Paginated<TEntity>> {
    const { limit, pageNo, sortDir, sortKey, skipPagination } = sortOffsetLimit;

    const skip = skipPagination ? 0 : limit * (pageNo - 1);

    const findOptions: FindManyOptions<TEntity> = {
      where,
      take: skipPagination ? undefined : limit,
      skip: skipPagination ? undefined : skip,
    };

    if (sortKey) {
      findOptions.order = {
        [sortKey]: sortDir ?? SortDir.DESC,
      } as any;
    }

    const [items, totalItems] = await repo.findAndCount(findOptions);

    const totalPages = skipPagination ? 1 : Math.ceil(totalItems / limit);
    const morePages = !skipPagination && pageNo < totalPages;

    return {
      items,
      totalItems: skipPagination ? items.length : totalItems,
      totalPages,
      morePages,
    };
  }
}
