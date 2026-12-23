import { CacheModule } from '@modules/cache/cache.module';
import { UserSession } from '@modules/database/entities/user-session.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionService } from './session.service';

@Module({
  imports: [CacheModule, TypeOrmModule.forFeature([UserSession])],
  providers: [SessionService],
  exports: [SessionService],
})
export class SessionModule {}
