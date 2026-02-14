import { CacheModule } from '@modules/cache/cache.module';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { TransactionsModule } from '@modules/transactions/transactions.module';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Transaction } from 'typeorm';
import { WalletService } from './wallet.service';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, Transaction]), CacheModule, forwardRef(() => TransactionsModule)],
  providers: [WalletService],
  exports: [WalletService],
})
export class WalletModule {}
