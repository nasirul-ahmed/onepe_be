import { Transaction } from '@modules/database/entities/transaction.entity';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletModule } from '../wallet/wallet.module';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [TypeOrmModule.forFeature([Transaction]), forwardRef(() => WalletModule)],
  providers: [TransactionsService],
  exports: [TransactionsService],
})
export class TransactionsModule {}
