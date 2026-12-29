import { WalletModule } from '@modules/wallet/wallet.module';
import { Module } from '@nestjs/common';
import { RewardAccountService } from './reward-account.service';

/** Its own module: both the back office (adding money) and rewards (paying them) need it. */
@Module({
  imports: [WalletModule],
  providers: [RewardAccountService],
  exports: [RewardAccountService],
})
export class RewardAccountModule {}
