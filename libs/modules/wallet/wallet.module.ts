import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { Transaction } from '../transactions/entities/transaction.entity';
import { TransactionsModule } from '../transactions/transactions.module';
import { Wallet } from '../database/entities/wallet.entity';
import { WalletService } from './wallet.service';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, Transaction]), CacheModule, forwardRef(() => TransactionsModule)],
  providers: [WalletService],
  controllers: [],
  exports: [WalletService],
})
export class WalletModule {}
