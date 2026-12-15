import { SearchItem } from '@modules/database/entities/search-item.entity';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SearchLoader } from './search.loader';
import { SearchService } from './search.service';
import { CacheModule } from '@modules/cache/cache.module';

@Module({
  imports: [MonitoringModule, CacheModule, TypeOrmModule.forFeature([SearchItem])],
  providers: [SearchService, SearchLoader],
  exports: [SearchService, SearchLoader],
})
export class SearchModule {}
