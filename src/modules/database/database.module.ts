import { DatabaseConfigModule } from '@configuration/database';
import { DatabaseConfigService } from '@configuration/database/configuration.service';
import { Global, Module } from '@nestjs/common';
// import { MongooseModule } from '@nestjs/mongoose';
import { CacheModule } from '@modules/cache/cache.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DATABASE_ENTITIES } from './database-entities';
import { DatabaseService } from './database.service';

@Global()
@Module({
  imports: [
    CacheModule,
    // MongoDB connection
    // MongooseModule.forRootAsync({
    //   imports: [DatabaseConfigModule],
    //   useFactory: async (config: DatabaseConfigService) => ({
    //     uri: config.mongodb.uri,
    //     autoIndex: false,
    //   }),
    //   inject: [DatabaseConfigService],
    // }),

    // Postgres connection
    TypeOrmModule.forRootAsync({
      imports: [DatabaseConfigModule],
      useFactory: async (config: DatabaseConfigService) => {
        // console.log('Postgres Config:', config.postgres); // Debug log to check config values
        return {
          ...config.postgres,
          type: 'postgres' as const,
          entities: DATABASE_ENTITIES,
          migrationsRun: config.postgres.migrationsRun,
          migrationsTableName: config.postgres.migrationsTableName,
          migrations: [__dirname + '/migrations/*.{ts,js}'],
          // Always false (see database config). Schema changes are migrations — `yarn migration:run`.
          synchronize: config.postgres.synchronize,
        };
      },
      inject: [DatabaseConfigService],
    }),
  ],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
