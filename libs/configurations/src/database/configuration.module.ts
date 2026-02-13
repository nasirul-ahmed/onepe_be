import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DatabaseConfigService } from './configuration.service';
import mongodb from './mongodb/configuration';
import postgres from './postgress/configuration';
/**
 * Import and provide Mongodb & Postgres database configuration related classes.
 *
 * @module
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      load: [mongodb, postgres],
      envFilePath: ['.env'],
      isGlobal: true,
    }),
  ],
  providers: [ConfigService, DatabaseConfigService],
  exports: [ConfigService, DatabaseConfigService],
})
export class DatabaseConfigModule {}
