import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseConfigModule } from '@onepe/configuration/database';
import { DatabaseConfigService } from '@onepe/configuration/database/configuration.service';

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
      useFactory: async (config: DatabaseConfigService) => {
        return {
          type: 'postgres' as const,
          entities: [
            // User,
            // CMSUser,
            // Wallet,
            // Transaction,
            // Notification,
            // NotificationPreference,
            // OTP,
            // Banner,
            // Plan,
            // Operator,
            // Circle,
            // Payment,
          ],
          migrationsRun: config.postgres.migrationsRun,
          migrationsTableName: config.postgres.migrationsTableName,
          migrations: ['dist/migrations/*.js'],
          ...config.postgres,
          synchronize: process.env.NODE_ENV === 'development', // Enable for development
        };
      },
      inject: [DatabaseConfigService],
    }),
  ],
  providers: [],
  exports: [],
})
export class DatabaseModule {}
