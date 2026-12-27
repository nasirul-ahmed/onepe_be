import { PlanSyncScheduler } from '@modules/mobile-plans/plans-sync.scheduler';
import { PlansSyncService } from '@modules/mobile-plans/plans-sync.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestApp } from './support/app';
import { clearRedisState } from './support/db';

/**
 * M12.14: every pm2 instance fires the daily plan-sync cron at the same minute. Only one may run
 * the sync, so the plans API isn't called once per instance.
 */
describe('Daily plan sync runs once per day across instances', () => {
  let app: NestFastifyApplication;
  let scheduler: PlanSyncScheduler;
  let syncAll: jest.SpyInstance;

  beforeAll(async () => {
    app = await createTestApp();
    scheduler = app.get(PlanSyncScheduler);
    const sync = app.get(PlansSyncService);
    jest.spyOn(sync, 'isConfigured').mockReturnValue(true);
    syncAll = jest.spyOn(sync, 'syncAllPlans').mockResolvedValue({ success: 0, failed: 0 });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  beforeEach(async () => {
    await clearRedisState();
    syncAll.mockClear();
  });

  it('lets exactly one of three simultaneous runs sync, then allows the next day', async () => {
    // 1 Feb 02:00 IST is 31 Jan 20:30 UTC: the claim must be for 1 February, not 31 January.
    const firstFeb = new Date('2027-01-31T20:30:00Z');
    const results = await Promise.all([
      scheduler.dailySync(firstFeb),
      scheduler.dailySync(firstFeb),
      scheduler.dailySync(firstFeb),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(syncAll).toHaveBeenCalledTimes(1);

    expect(await scheduler.dailySync(new Date('2027-02-01T05:00:00Z'))).toBe(false); // same day, later retry
    expect(await scheduler.dailySync(new Date('2027-02-01T20:30:00Z'))).toBe(true); // 2 February IST
    expect(syncAll).toHaveBeenCalledTimes(2);
  });

  it('claims nothing while the plans API is not configured', async () => {
    jest.spyOn(app.get(PlansSyncService), 'isConfigured').mockReturnValueOnce(false);
    expect(await scheduler.dailySync(new Date('2027-03-31T20:30:00Z'))).toBe(false);
    expect(await scheduler.dailySync(new Date('2027-03-31T20:30:00Z'))).toBe(true); // that day is still free
  });
});
