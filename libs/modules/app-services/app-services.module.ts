import { CacheModule } from '@modules/cache/cache.module';
import { AppService } from '@modules/database/entities/app-service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppServices } from './app-services.service';

@Module({
  imports: [CacheModule, TypeOrmModule.forFeature([AppService])],
  exports: [AppServices],
  providers: [AppServices],
})
export class AppServiceModule {}
