import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SERVICE_ORDER_SUCCEEDED_EVENT, TOPUP_SUCCEEDED_EVENT } from '@shared/constants/events';
import { InvitesService } from './invites.service';
import { RewardAccountAdminService } from './reward-account-admin.service';
import { RewardProofService } from './reward-proof.service';
import { ScratchCardsService } from './scratch-cards.service';

/**
 * Gives rewards after a payment. The events make it instant; the sweep finds what an event missed (a crash, a payment
 * settled by staff, or an empty rewards account). A failure here never touches the payment, which has already
 * committed. Every job is safe to run on several servers at once.
 */
@Injectable()
export class RewardsScheduler {
  constructor(
    private readonly cards: ScratchCardsService,
    private readonly invites: InvitesService,
    private readonly account: RewardAccountAdminService,
    private readonly proof: RewardProofService,
    private readonly monitor: MonitoringService,
  ) {}

  @OnEvent(SERVICE_ORDER_SUCCEEDED_EVENT, { async: true })
  async onOrder({ orderId }: { orderId: string }): Promise<void> {
    await this.attempt('Giving a scratch card', () => this.cards.giveFor(RewardTrigger.FIRST_RECHARGE, orderId));
    await this.attempt('Paying an invite', () => this.invites.onPayment(orderId));
  }

  @OnEvent(TOPUP_SUCCEEDED_EVENT, { async: true })
  async onTopup({ topupId }: { topupId: string }): Promise<void> {
    await this.attempt('Giving a scratch card', () => this.cards.giveFor(RewardTrigger.FIRST_TOPUP, topupId));
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'reward-sweep' })
  async sweep(): Promise<void> {
    const cards = await this.attempt('The scratch card sweep', () => this.cards.sweep());
    const invites = await this.attempt('The invite sweep', () => this.invites.sweep());
    if (cards || invites) this.monitor.warn(`Reward sweep: ${cards ?? 0} cards given, ${invites ?? 0} invites paid`);
  }

  @Cron('35 * * * *', { name: 'reward-expiry', timeZone: 'Asia/Kolkata' })
  async expireOld(): Promise<void> {
    const cards = await this.attempt('Closing expired cards', () => this.cards.expireOld());
    const invites = await this.attempt('Closing expired invites', () => this.invites.expireOld());
    if (cards || invites) this.monitor.info(`Rewards expired: ${cards ?? 0} cards, ${invites ?? 0} invites`);
  }

  @Cron('15 * * * *', { name: 'reward-account-low', timeZone: 'Asia/Kolkata' })
  async warnIfLow(): Promise<void> {
    if (await this.attempt('Checking for a low rewards account', () => this.account.warnIfLow())) {
      this.monitor.warn('The rewards account is low');
    }
  }

  @Cron('20 3 * * *', { name: 'reward-account-proof', timeZone: 'Asia/Kolkata' })
  async prove(): Promise<void> {
    const found = await this.attempt('Proving the rewards account', () => this.proof.check());
    if (found?.length) {
      this.monitor.error("The rewards account doesn't add up", { context: RewardsScheduler.name, data: { found } });
    }
  }

  /** Logs a failure instead of throwing: the next run tries again. */
  private async attempt<T>(what: string, job: () => Promise<T>): Promise<T | undefined> {
    try {
      return await job();
    } catch (error) {
      this.monitor.error(`${what} failed; the next run tries again`, { context: RewardsScheduler.name, error });
      return undefined;
    }
  }
}
