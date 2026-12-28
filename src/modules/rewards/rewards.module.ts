import { AppConfigModule } from '@configuration/app';
import { BackOfficeModule } from '@modules/back-office/back-office.module';
import { CmsModule } from '@modules/cms/cms.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { InvitesService } from './invites.service';
import { RewardsAdminService } from './rewards-admin.service';
import { RewardsScheduler } from './rewards.scheduler';
import { ScratchCardsService } from './scratch-cards.service';

/** Invites and scratch cards (docs/m15-services-rewards.md). */
@Module({
  imports: [AppConfigModule, MonitoringModule, WalletModule, CmsModule, BackOfficeModule],
  providers: [InvitesService, ScratchCardsService, RewardsScheduler, RewardsAdminService],
  exports: [InvitesService, ScratchCardsService, RewardsAdminService],
})
export class RewardsModule {}
