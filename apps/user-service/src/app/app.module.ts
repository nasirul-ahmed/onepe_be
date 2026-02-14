import { DatabaseConfigModule } from '@configuration/database';
import { JWTConfigModule } from '@configuration/jwt';
import { AuthModule } from '@modules/auth/auth.module';
import { CacheModule } from '@modules/cache/cache.module';
import { DatabaseModule } from '@modules/database/database.module';
// import { DatabaseModule } from '@modules/database';
import { InvitationsModule } from '@modules/invitations/invation.module';
import { UsersModule } from '@modules/users/users.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthController } from '../controllers/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    JWTConfigModule,
    CacheModule,
    AuthModule,
    UsersModule,
    InvitationsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
