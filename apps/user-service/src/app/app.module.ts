import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseConfigModule } from '@onepe/configuration/database';
import { JWTConfigModule } from '@onepe/configuration/jwt';
import { AuthModule } from '@onepe/modules/auth/auth.module';
import { CacheModule } from '@onepe/modules/cache/cache.module';
import { CMSModule } from '@onepe/modules/cms/cms.module';
import { InvitationsModule } from '@onepe/modules/invitations/invation.module';
import { UsersModule } from '@onepe/modules/users/users.module';
import { UsersController } from '../controllers/users.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseConfigModule,
    JWTConfigModule,
    CacheModule,
    AuthModule,
    UsersModule,
    CMSModule,
    InvitationsModule,
  ],
  controllers: [UsersController],
})
export class AppModule {}
