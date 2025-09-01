import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IMongoConnectionOptions } from '@shared/interfaces/IMongoConnectionOptions';
import { IPostgresConnectionOptions } from '@shared/interfaces/IPostgesConnectionOptions';
import { OTP } from 'src/modules/auth/entities/otp.entity';
import { NotificationPreference } from 'src/modules/notifications/entities/notification-preference.entity';
import { Notification } from 'src/modules/notifications/entities/notification.entity';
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
      useFactory: (config: ConfigService) => ({
        type: 'postgres', // required to define explicitly
        entities: [User, Wallet, Transaction, Notification, NotificationPreference, OTP],
        synchronize: true,
        ...config.get<IPostgresConnectionOptions>('database.postgres'),
      }),
    }),
  ],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class DatabaseConfigModule {}
