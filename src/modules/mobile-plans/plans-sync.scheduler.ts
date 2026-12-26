import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRedis, Redis, RedisDatabase } from '@onepe/redis';
import { PlansSyncService } from './plans-sync.service';

/** Long enough to cover any retry of the cron that month; short enough to free the key afterwards. */
const SYNC_CLAIM_TTL_SECONDS = 7 * 24 * 60 * 60;

@Injectable()
export class PlanSyncScheduler {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly syncService: PlansSyncService,
    @InjectRedis(RedisDatabase.DEFAULT) private readonly redis: Redis,
  ) {}

  // 2am on 1st of every month — low traffic window
  @Cron('0 2 1 * *', { name: 'plans-monthly-sync', timeZone: 'Asia/Kolkata' })
  async monthlySync(now = new Date()): Promise<boolean> {
    if (!this.syncService.isConfigured()) {
      // Dev and demo run on seeded plans; skipping avoids one failing HTTP call per operator/circle.
      this.monitor.info('Monthly plan sync skipped: PLANS_API_URL / PLANS_API_KEY not set');
      return false;
    }

    // Every pm2 instance fires this cron at the same minute (M12.14). The first to claim the month runs
    // the sync; the rest skip. A claim rather than a lock: the sync is rate-limited per operator/circle
    // and can outlast any sensible lock TTL. A crashed run is not retried until next month; its
    // failure is in the logs and an operator can sync by hand.
    const month = istMonth(now);
    const claimed = await this.redis.set(
      `plans-sync:claim:${month}`,
      String(process.pid),
      'EX',
      SYNC_CLAIM_TTL_SECONDS,
      'NX',
    );
    if (claimed !== 'OK') {
      this.monitor.info(`Monthly plan sync for ${month} already claimed by another instance`);
      return false;
    }

    this.monitor.info(`Starting monthly plan sync for ${month}`);
    await this.syncService.syncAllPlans();
    this.monitor.info('Monthly plan sync complete');
    return true;
  }
}

/** `YYYY-MM` of the given instant in India (UTC+5:30, no DST), matching the cron's time zone. */
function istMonth(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 7);
}
