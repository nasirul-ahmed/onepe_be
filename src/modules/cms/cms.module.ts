import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JWTModule } from '../jwt/jwt.module';
import { CMSController } from './cms.controller';
import { CMSUser } from './entities/cms-user.entity';
import { CMSAuthService } from './services/cms-auth.service';
import { CMSUsersService } from './services/cms-users.service';

@Module({
  imports: [TypeOrmModule.forFeature([CMSUser]), JWTModule],
  controllers: [CMSController],
  providers: [CMSAuthService, CMSUsersService],
  exports: [CMSAuthService, CMSUsersService],
})
export class CMSModule {}
