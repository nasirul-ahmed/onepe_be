import { PlanSyncScheduler } from '@modules/mobile-plans/plans-sync.scheduler';
import { PlansSyncService } from '@modules/mobile-plans/plans-sync.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestApp } from './support/app';
import { clearRedisState } from './support/db';

/**
 * M12.14: every pm2 instance fires the monthly plan-sync cron at the same minute. Only one may run
 * the sync, so the plans API isn't called once per instance.
 */
describe('Monthly plan sync runs once per month across instances', () => {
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

  it('lets exactly one of three simultaneous runs sync, then allows the next month', async () => {
    // 1 Feb 02:00 IST is 31 Jan 20:30 UTC: the claim must be for February, not January.
    const feb = new Date('2027-01-31T20:30:00Z');
    const results = await Promise.all([
      scheduler.monthlySync(feb),
      scheduler.monthlySync(feb),
      scheduler.monthlySync(feb),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(syncAll).toHaveBeenCalledTimes(1);

    expect(await scheduler.monthlySync(new Date('2027-02-01T05:00:00Z'))).toBe(false); // same month, later retry
    expect(await scheduler.monthlySync(new Date('2027-02-28T20:30:00Z'))).toBe(true); // 1 March IST
    expect(syncAll).toHaveBeenCalledTimes(2);
  });

  it('claims nothing while the plans API is not configured', async () => {
    jest.spyOn(app.get(PlansSyncService), 'isConfigured').mockReturnValueOnce(false);
    expect(await scheduler.monthlySync(new Date('2027-03-31T20:30:00Z'))).toBe(false);
    expect(await scheduler.monthlySync(new Date('2027-03-31T20:30:00Z'))).toBe(true); // April still free
  });
});
