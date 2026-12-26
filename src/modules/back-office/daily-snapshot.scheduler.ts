import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BankChecksService } from './bank-checks.service';
import { DailySnapshotService } from './daily-snapshot.service';

/**
 * Freezes yesterday's figures (BO2.2). Runs at five past every hour, IST, rather than once at 00:05, so a server that
 * was down at midnight still captures the day when it comes back; once the row exists each run is one cheap SELECT.
 * Every instance runs this; the snapshot's primary key keeps one row per day.
 */
@Injectable()
export class DailySnapshotScheduler {
  constructor(
    private readonly snapshots: DailySnapshotService,
    private readonly bankChecks: BankChecksService,
    private readonly monitor: MonitoringService,
  ) {}

  @Cron('5 * * * *', { name: 'daily-money-snapshot', timeZone: 'Asia/Kolkata' })
  async captureYesterday(): Promise<void> {
    try {
      if (await this.snapshots.captureYesterdayIfMissing()) this.monitor.info('Daily money snapshot written');
    } catch (error) {
      this.monitor.error('Daily money snapshot failed', { error: (error as Error).message });
    }
  }

  /**
   * BO4.3: after noon IST, an owner alert when yesterday has no bank check. Every instance runs it; the alert's
   * partial unique index keeps one per day, so later runs are a no-op.
   */
  @Cron('10 * * * *', { name: 'bank-check-reminder', timeZone: 'Asia/Kolkata' })
  async remindBankCheck(): Promise<void> {
    try {
      if (await this.bankChecks.remindIfYesterdayUnchecked()) this.monitor.info('Bank check reminder raised');
    } catch (error) {
      this.monitor.error('Bank check reminder failed', { error: (error as Error).message });
    }
  }
}
