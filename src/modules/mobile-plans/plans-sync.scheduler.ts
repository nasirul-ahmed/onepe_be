import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRedis, Redis, RedisDatabase } from '@onepe/redis';
import { PlansSyncService } from './plans-sync.service';

/** Longer than the day it covers, so a late instance can't run the same day again; then Redis drops it. */
const SYNC_CLAIM_TTL_SECONDS = 48 * 60 * 60;

@Injectable()
export class PlanSyncScheduler {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly syncService: PlansSyncService,
    @InjectRedis(RedisDatabase.DEFAULT) private readonly redis: Redis,
  ) {}

  // 2am every day, the quietest time. One provider call per operator and circle (88 today), then the whole day is
  // served from our own database.
  @Cron('0 2 * * *', { name: 'plans-daily-sync', timeZone: 'Asia/Kolkata' })
  async dailySync(now = new Date()): Promise<boolean> {
    if (!this.syncService.isConfigured()) {
      // Dev and demo run on seeded plans; skipping avoids one failing HTTP call per operator/circle.
      this.monitor.info('Daily plan sync skipped: PLANS_API_URL / PLANS_API_KEY not set');
      return false;
    }

    // Every pm2 instance fires this cron at the same minute (M12.14). The first to claim the day runs
    // the sync; the rest skip. A claim rather than a lock: the sync is rate-limited per operator/circle
    // and can outlast any sensible lock TTL. A crashed run is not retried until the next night;
    // until then yesterday's plans stay on sale, and an admin can refresh one circle from the CMS.
    const day = istDay(now);
    const claimed = await this.redis.set(
      `plans-sync:claim:${day}`,
      String(process.pid),
      'EX',
      SYNC_CLAIM_TTL_SECONDS,
      'NX',
    );
    if (claimed !== 'OK') {
      this.monitor.info(`Plan sync for ${day} already claimed by another instance`);
      return false;
    }

    this.monitor.info(`Starting plan sync for ${day}`);
    await this.syncService.syncAllPlans();
    this.monitor.info('Plan sync complete');
    return true;
  }
}

/** `YYYY-MM-DD` of the given instant in India (UTC+5:30, no DST), matching the cron's time zone. */
function istDay(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
