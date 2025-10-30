import { Module } from '@nestjs/common';
import { PlansModule } from '../plans/plans.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { WalletModule } from '../wallet/wallet.module';
import { RechargeController } from './recharge.controller';
import { RechargeService } from './recharge.service';

@Module({
  imports: [WalletModule, TransactionsModule, PlansModule],
  controllers: [RechargeController],
  providers: [RechargeService],
  exports: [RechargeService],
})
export class RechargeModule {}
