import { Injectable } from '@nestjs/common';
// import { FilterQuery, Model } from 'mongoose';

@Injectable()
export class DatabaseService {
  constructor() {}

//   public async getPaginatedData<TSchema>(
//     model: Model<TSchema>,
//     sortOffsetLimit: SortOffsetLimitArgs,
//     filter: FilterQuery<TSchema> = {},
//   ): Promise<Paginated<TSchema>> {
//     const { limit, pageNo, sortDir, sortKey, skipPagination } = sortOffsetLimit;
//     let { skip } = sortOffsetLimit;

//     if (!skipPagination) {
//       skip = limit * (pageNo - 1);
//     }

//     const mainQuery = model.find(filter);
//     if (!skipPagination) {
//       mainQuery.skip(skip).limit(limit);
//     }

//     if (sortKey) {
//       if (sortDir === SortDir.ASC) {
//         mainQuery.sort(sortKey);
//       } else if (sortDir === SortDir.DESC) {
//         mainQuery.sort('-' + sortKey);
//       }
//     }

//     const [data, totalItems] = await Promise.all([mainQuery, model.countDocuments(filter)]);

//     const totalPages = skipPagination ? 1 : Math.ceil(totalItems / limit);

//     const morePages = !skipPagination && totalPages > pageNo;

//     const finalData: Paginated<TSchema> = {
//       items: data,
//       totalItems: skipPagination ? data.length : totalItems,
//       totalPages,
//       morePages,
//     };

//     return finalData;
//   }
}
