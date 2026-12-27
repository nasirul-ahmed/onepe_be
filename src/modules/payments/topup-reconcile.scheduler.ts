import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { MonitoringService } from '@modules/monitoring';
import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { PaymentsService } from './payments.service';

/** Young top-ups are left alone: the user is still paying, and the webhook normally settles them in seconds. */
const MIN_AGE_MINUTES = 5;
/** Waits double from 5 minutes up to this, so the last of MAX_CHECKS falls about two days after the first. */
const MAX_WAIT_MINUTES = 6 * 60;
export const MAX_TOPUP_CHECKS = 14;
/** Per run. Small, so a slow gateway can't keep claimed rows waiting for long. */
const BATCH = 15;

/**
 * M12.1: a webhook can get lost, and then money the customer paid would never reach the wallet. This job asks the
 * gateway about every top-up that has been pending too long, and about recently failed ones: the user can pay the same
 * order again after a failed attempt. Safe on every instance at once: a row is claimed by
 * moving its next check forward in one statement, and settling is idempotent.
 */
@Injectable()
export class TopupReconcileScheduler {
  constructor(
    private readonly dataSource: DataSource,
    private readonly payments: PaymentsService,
    private readonly monitor: MonitoringService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'topup-reconcile' })
  async reconcilePending(): Promise<void> {
    await this.flagStranded();
    const ids = await this.claimDue();
    if (!ids.length) return;

    const topups = await this.dataSource.getRepository(WalletTopups).findBy({ id: In(ids) });
    // One at a time: gateways limit how fast we may ask, and nobody is waiting for the answer.
    for (const topup of topups) await this.checkOne(topup);
  }

  private async checkOne(topup: WalletTopups): Promise<void> {
    const lastTry = topup.retryCount >= MAX_TOPUP_CHECKS;
    try {
      const isFinal = await this.payments.reconcileTopup(topup, lastTry);
      if (!isFinal) return;
      await this.dataSource
        .getRepository(WalletTopups)
        .update(topup.id, { retryCount: MAX_TOPUP_CHECKS, nextRetryAt: null });
      this.monitor.info('Top-up settled by asking the gateway', { data: { topupId: topup.id } });
    } catch (error) {
      this.monitor.warn('Could not reconcile a top-up', {
        context: TopupReconcileScheduler.name,
        data: { topupId: topup.id, gateway: topup.gateway, check: topup.retryCount, reason: (error as Error)?.message },
      });
      // Also when it is marked failed: the user may have paid the same order after a failed attempt.
      if (lastTry) await this.payments.flagUnanswered(topup);
    }
  }

  /**
   * The server stopped during a top-up's last check, so nobody saw its answer. A finished check clears nextRetryAt or
   * records a review reason; a row with neither, long after its last check, was left behind.
   */
  private async flagStranded(): Promise<void> {
    const stranded = await this.dataSource
      .getRepository(WalletTopups)
      .createQueryBuilder('t')
      .where(`t.status IN ('pending', 'failed')`)
      .andWhere('t.retryCount >= :max', { max: MAX_TOPUP_CHECKS })
      .andWhere('t.nextRetryAt < now()')
      .andWhere('t.reviewReason IS NULL')
      .limit(BATCH)
      .getMany();
    for (const topup of stranded) await this.payments.flagUnanswered(topup);
  }

  /** Due top-ups, each handed to one instance only. The check is counted before it is made, so a crash can't loop. */
  private async claimDue(): Promise<string[]> {
    const [rows] = await this.dataSource.query(
      `UPDATE wallet_topups
          SET "retryCount" = "retryCount" + 1,
              "nextRetryAt" = now() + make_interval(mins => least($1 * power(2, "retryCount"), $2)::int)
        WHERE id IN (
          SELECT id FROM wallet_topups
           WHERE (status = 'pending'
                  OR (status = 'failed' AND "gatewayOrderId" IS NOT NULL AND "createdAt" > now() - interval '3 days'))
             AND "retryCount" < $3
             AND "createdAt" < now() - make_interval(mins => $1)
             AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= now())
           ORDER BY "createdAt"
           LIMIT $4
           FOR UPDATE SKIP LOCKED)
        RETURNING id`,
      [MIN_AGE_MINUTES, MAX_WAIT_MINUTES, MAX_TOPUP_CHECKS, BATCH],
    );
    return rows.map((row: { id: string }) => row.id);
  }
}
