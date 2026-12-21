import { DatabaseConfigModule } from '@configuration/database';
import { DatabaseConfigService } from '@configuration/database/configuration.service';
import { Global, Module } from '@nestjs/common';
// import { MongooseModule } from '@nestjs/mongoose';
import { CacheModule } from '@modules/cache/cache.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseService } from './database.service';
import { AppService } from './entities/app-service';
import { Banner } from './entities/banner.entity';
import { MobilePlan } from './entities/mobile-plan.entity';
import { Notification } from './entities/notification.entity';
import { OperatorCircle } from './entities/operator-circle.entity';
import { OTP } from './entities/otp.entity';
import { PaymentWebhookEvent } from './entities/payment-webhook-event.entity';
import { SearchItem } from './entities/search-item.entity';
import { ServiceOrder } from './entities/service-order.entity';
import { Transaction } from './entities/transaction.entity';
import { UserDevice } from './entities/user-devices.entity';
import { UserPreference } from './entities/user-preferences.entity';
import { User } from './entities/user.entity';
import { WalletLedger } from './entities/wallet-ledger.entity';
import { WalletTopups } from './entities/wallet-topups.entity';
import { Wallet } from './entities/wallet.entity';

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
          entities: [
            User,
            OTP,
            Wallet,
            WalletLedger,
            Transaction,
            UserDevice,
            Notification,
            WalletTopups,
            Banner,
            SearchItem,
            AppService,
            UserPreference,
            ServiceOrder,
            MobilePlan,
            OperatorCircle,
            PaymentWebhookEvent,
          ],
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
