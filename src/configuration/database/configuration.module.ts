import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IMongoConnectionOptions } from '@shared/interfaces/IMongoConnectionOptions';
import { IPostgresConnectionOptions } from '@shared/interfaces/IPostgesConnectionOptions';
import { OTP } from 'src/modules/auth/entities/otp.entity';
import { Banner } from 'src/modules/banners/entities/banner.entity';
import { CMSUser } from 'src/modules/cms/entities/cms-user.entity';
import { NotificationPreference } from 'src/modules/notifications/entities/notification-preference.entity';
import { Notification } from 'src/modules/notifications/entities/notification.entity';
import { Payment } from 'src/modules/payments/entities/payment.entity';
import { Circle } from 'src/modules/plans/entities/circle.entity';
import { Operator } from 'src/modules/plans/entities/operator.entity';
import { Plan } from 'src/modules/plans/entities/plan.entity';
import { Transaction } from 'src/modules/transactions/entities/transaction.entity';
import { User } from 'src/modules/users/entities/user.entity';
import { Wallet } from 'src/modules/wallet/entities/wallet.entity';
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
    // MongoDB connection
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => config.get<IMongoConnectionOptions>('database.mongodb'),
    }),

    // Postgres connection
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const postgresConfig = config.get<IPostgresConnectionOptions>('database.postgres');
        return {
          type: 'postgres' as const,
          entities: [
            User,
            CMSUser,
            Wallet,
            Transaction,
            Notification,
            NotificationPreference,
            OTP,
            Banner,
            Plan,
            Operator,
            Circle,
            Payment,
          ],
          migrationsRun: postgresConfig.migrationsRun,
          migrationsTableName: postgresConfig.migrationsTableName,
          migrations: ['dist/migrations/*.js'],
          ...postgresConfig,
          synchronize: process.env.NODE_ENV === 'development', // Enable for development
        };
      },
    }),
  ],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class DatabaseConfigModule {}
