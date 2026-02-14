import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseConfigModule } from '@configuration/database';
import { JWTConfigModule } from '@configuration/jwt';
import { AuthModule } from '@modules/auth/auth.module';
import { CacheModule } from '@modules/cache/cache.module';
import { InvitationsModule } from '@modules/invitations/invation.module';
import { UsersModule } from '@modules/users/users.module';
import { UsersController } from '../controllers/users.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseConfigModule,
    JWTConfigModule,
    CacheModule,
    AuthModule,
    UsersModule,
    InvitationsModule,
  ],
  controllers: [UsersController],
})
export class AppModule {}
