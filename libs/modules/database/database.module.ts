import { DatabaseConfigModule } from '@configuration/database';
import { DatabaseConfigService } from '@configuration/database/configuration.service';
import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseService } from './database.service';

@Global()
@Module({
  imports: [
    // MongoDB connection
    MongooseModule.forRootAsync({
      imports: [DatabaseConfigModule],
      useFactory: async (config: DatabaseConfigService) => ({
        uri: config.mongodb.uri,
        autoIndex: false,
      }),
      inject: [DatabaseConfigService],
    }),

    // Postgres connection
    TypeOrmModule.forRootAsync({
      imports: [DatabaseConfigModule],
      useFactory: async (config: DatabaseConfigService) => ({
        ...config.postgres,
        type: 'postgres' as const,
        entities: [__dirname + '/entities/*.{ts,js}'],
        migrationsRun: config.postgres.migrationsRun,
        migrationsTableName: config.postgres.migrationsTableName,
        migrations: [__dirname + '/migrations/*.{ts,js}'],
        synchronize: process.env.NODE_ENV === 'development', // Enable for development
      }),
      inject: [DatabaseConfigService],
    }),
  ],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
