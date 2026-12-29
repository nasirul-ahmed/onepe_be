import { AppConfigModule } from '@configuration/app';
import { BackOfficeModule } from '@modules/back-office/back-office.module';
import { CmsModule } from '@modules/cms/cms.module';
import { RewardAccountModule } from '@modules/reward-account/reward-account.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { InvitesService } from './invites.service';
import { RewardAccountAdminService } from './reward-account-admin.service';
import { RewardProofService } from './reward-proof.service';
import { RewardRefusalsService } from './reward-refusals.service';
import { RewardReportsService } from './reward-reports.service';
import { RewardsAdminService } from './rewards-admin.service';
import { RewardsScheduler } from './rewards.scheduler';
import { ScratchCardsService } from './scratch-cards.service';

/** Invites, scratch cards and the CMS side of rewards (docs/m16-rewards-account.md). */
@Module({
  imports: [AppConfigModule, MonitoringModule, RewardAccountModule, CmsModule, BackOfficeModule],
  providers: [
    InvitesService,
    ScratchCardsService,
    RewardsScheduler,
    RewardsAdminService,
    RewardAccountAdminService,
    RewardRefusalsService,
    RewardReportsService,
    RewardProofService,
  ],
  exports: [
    InvitesService,
    ScratchCardsService,
    RewardsAdminService,
    RewardAccountAdminService,
    RewardRefusalsService,
    RewardReportsService,
  ],
})
export class RewardsModule {}
