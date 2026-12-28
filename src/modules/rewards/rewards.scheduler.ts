import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SERVICE_ORDER_SUCCEEDED_EVENT, TOPUP_SUCCEEDED_EVENT } from '@shared/constants/events';
import { ScratchCardsService, ScratchTrigger } from './scratch-cards.service';

/**
 * Gives scratch cards after a payment. The events make it instant; the sweep finds what an event missed (a crash, or a
 * payment settled by staff). A failure here never touches the payment, which has already committed.
 */
@Injectable()
export class RewardsScheduler {
  constructor(
    private readonly cards: ScratchCardsService,
    private readonly monitor: MonitoringService,
  ) {}

  @OnEvent(SERVICE_ORDER_SUCCEEDED_EVENT, { async: true })
  onOrder({ orderId }: { orderId: string }) {
    return this.give(RewardTrigger.FIRST_RECHARGE, orderId);
  }

  @OnEvent(TOPUP_SUCCEEDED_EVENT, { async: true })
  onTopup({ topupId }: { topupId: string }) {
    return this.give(RewardTrigger.FIRST_TOPUP, topupId);
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'scratch-card-sweep' })
  async sweep(): Promise<void> {
    try {
      const given = await this.cards.sweep();
      if (given) this.monitor.warn(`Scratch card sweep gave ${given} missing cards`);
    } catch (error) {
      this.monitor.error('Scratch card sweep failed', { context: RewardsScheduler.name, error });
    }
  }

  private async give(trigger: ScratchTrigger, sourceId: string): Promise<void> {
    try {
      await this.cards.giveFor(trigger, sourceId);
    } catch (error) {
      this.monitor.error(`Giving a scratch card failed; the sweep will try again`, {
        context: RewardsScheduler.name,
        error,
        data: { trigger, sourceId },
      });
    }
  }
}
