import { DatabaseModule } from '@modules/database';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { Transaction } from '../database/entities/transaction.entity';
import { WalletLedger } from '../database/entities/wallet-ledger.entity';
import { Wallet } from '../database/entities/wallet.entity';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { WalletLedgerService } from './wallet-ledger.service';
import { WalletService } from './wallet.service';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Wallet, WalletTopups, Transaction, WalletLedger]),
    CacheModule,
    MonitoringModule,
    forwardRef(() => TransactionsModule),
    DatabaseModule,
  ],
  providers: [WalletService, WalletLedgerService],
  exports: [WalletService, WalletLedgerService],
})
export class WalletModule {}
