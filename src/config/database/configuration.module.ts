import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DatabaseConfigService } from './configuration.service';
import postgres from './postgress/configuration';
/**
 * Import and provide the Postgres database configuration.
 *
 * @module
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      load: [postgres],
      envFilePath: ['.env'],
      isGlobal: true,
    }),
  ],
  providers: [ConfigService, DatabaseConfigService],
  exports: [ConfigService, DatabaseConfigService],
})
export class DatabaseConfigModule {}
