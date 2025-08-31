import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtMiddleware } from '@shared/middlewares/jwt.middleware';
import { AppConfigModule, AppConfigService } from './configuration/app';
import { DatabaseConfigModule } from './configuration/database';
import { HealthModule } from './health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { MonitoringModule } from './modules/monitoring';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    HealthModule,
    MonitoringModule,
    AppConfigModule,
    DatabaseConfigModule,
    AuthModule,
    UsersModule,
  ],
  providers: [AppConfigService],
})
export class AppModule implements NestModule {
  constructor() {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(JwtMiddleware).forRoutes('*');
  }
}
