import { istToday } from '@modules/back-office/back-office-sql';
import { DailySnapshotService } from '@modules/back-office/daily-snapshot.service';
import { DashboardService } from '@modules/back-office/dashboard.service';
import { addDays } from '@modules/back-office/metrics.service';
import { CmsAuditLog } from '@modules/database/entities/cms-audit-log.entity';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { cmsAuth, cmsLogin, CmsSession, createCmsUser } from './support/cms';
import { clearRedisState, createUserWithWallet, dataSourceOf, truncateAllTables } from './support/db';

/**
 * Back office BO2: dashboard, daily report and daily snapshots. Past days use a fixed date so every time is exact;
 * a record belongs to the IST day it was created on.
 */
describe('Back office BO2: dashboard, daily report, snapshots', () => {
  let app: NestFastifyApplication;
  let owner: CmsSession;
  let admin: CmsSession;
  let viewer: CmsSession;
  let userId: string;

  /** A finished past IST day; 23:59 IST is 18:29 UTC the same date, 00:01 IST is 18:31 UTC the day before. */
  const DAY = '2026-11-10';

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
    app.get(DashboardService).clearCache();
    owner = await cmsLogin(app, (await createCmsUser(app, CMSRole.SUPER_ADMIN)).email);
    admin = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
    viewer = await cmsLogin(app, (await createCmsUser(app, CMSRole.VIEWER)).email);
    userId = (await createUserWithWallet(app)).user.id;
  });

  const get = (url: string, session: CmsSession = viewer) =>
    app.inject({ method: 'GET', url, headers: cmsAuth(session) });
  const post = (url: string, session: CmsSession) =>
    app.inject({ method: 'POST', url, headers: cmsAuth(session), payload: {} });

  /** `at` is UTC text, or a SQL expression when `sql` is set (e.g. "now() - interval '2 hours'"). */
  async function topup(amountPaise: number, status: string, at: string, o: { sql?: boolean; flag?: string } = {}) {
    const id = randomUUID();
    // A SQL expression is inlined (test-only constants); a UTC text time is a parameter.
    const when = o.sql ? `(${at}) AT TIME ZONE 'UTC'` : '$8::timestamp';
    await dataSourceOf(app).query(
      `INSERT INTO wallet_topups (id, "referenceId", "userId", amount, gateway, status, "gatewayOrderId",
                                  "reviewReason", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'demo', $5, $6, $7, ${when}, now())`,
      [
        id,
        `TOPUP_${id.slice(0, 8)}`,
        userId,
        amountPaise,
        status,
        `order_${id}`,
        o.flag ?? null,
        ...(o.sql ? [] : [at]),
      ],
    );
  }

  async function recharge(rupees: string, status: string, at: string, o: { sql?: boolean; operator?: string } = {}) {
    const id = `SO_${randomUUID()}`;
    const when = o.sql ? at : "($7::timestamp AT TIME ZONE 'UTC')";
    await dataSourceOf(app).query(
      `INSERT INTO service_orders (id, "userId", "transactionId", "serviceType", status, "targetIdentifier", amount,
                                   "providerId", metadata, "createdAt")
       VALUES ($1, $2, $3, 'MOBILE_RECHARGE', $4, '9876500001', $5, 'DEMO', $6::jsonb, ${when})`,
      [
        id,
        userId,
        `TXN_${id}`,
        status,
        rupees,
        JSON.stringify({ operatorId: o.operator ?? 'AIRTEL' }),
        ...(o.sql ? [] : [at]),
      ],
    );
  }

  /** The fixture day: mixed statuses, both units, records either side of both IST midnights. */
  async function seedDay() {
    await topup(10_000, 'success', '2026-11-09 18:31:00'); // 00:01 IST on DAY: counts
    await topup(50_000, 'success', '2026-11-10 04:30:00');
    await topup(20_000, 'success', '2026-11-10 18:29:00'); // 23:59 IST: counts
    await topup(7_000, 'success', '2026-11-10 10:00:00', { flag: 'amount mismatch' });
    await topup(5_000, 'failed', '2026-11-10 05:00:00');
    await topup(5_000, 'expired', '2026-11-10 06:00:00');
    await topup(3_000, 'refunded', '2026-11-10 07:00:00');
    await topup(4_000, 'pending', '2026-11-10 08:00:00');
    await topup(99_000, 'success', '2026-11-10 18:31:00'); // 00:01 IST the next day: excluded
    await topup(99_000, 'success', '2026-11-09 18:29:00'); // 23:59 IST the day before: excluded

    await recharge('199.00', 'SUCCESS', '2026-11-10 18:29:00');
    await recharge('10.50', 'SUCCESS', '2026-11-09 19:00:00', { operator: 'JIO' });
    await recharge('99.00', 'FAILED', '2026-11-10 09:00:00');
    await recharge('49.00', 'PENDING', '2026-11-10 09:30:00');
    await recharge('500.00', 'SUCCESS', '2026-11-10 18:31:00'); // next IST day: excluded
  }

  const expectedFigures = {
    date: DAY,
    topups: {
      count: 8,
      success: 4,
      failed: 2,
      refunded: 1,
      pending: 1,
      successPaise: 87_000,
      successRate: 57.1, // 4 of 7 finished
    },
    recharges: { count: 4, success: 2, failed: 1, pending: 1, successPaise: 20_950, successRate: 66.7 },
    flaggedTopups: 1,
    newUsers: 0, // the fixture customer was created today
    activeUsers: 0,
  };

  it('needs a CMS session; every role reads; only a super admin rebuilds', async () => {
    expect((await app.inject({ method: 'GET', url: '/cms/dashboard' })).statusCode).toBe(401);
    expect((await get('/cms/dashboard')).statusCode).toBe(200);
    expect((await get(`/cms/reports/daily?date=${DAY}`)).statusCode).toBe(200);
    expect((await post(`/cms/reports/daily/${DAY}/rebuild`, viewer)).statusCode).toBe(403);
    expect((await post(`/cms/reports/daily/${DAY}/rebuild`, admin)).statusCode).toBe(403);
    expect((await post(`/cms/reports/daily/${DAY}/rebuild`, owner)).statusCode).toBe(200);
  });

  it('refuses bad, missing, unknown and future dates', async () => {
    expect((await get('/cms/reports/daily')).statusCode).toBe(422);
    expect((await get('/cms/reports/daily?date=10-11-2026')).statusCode).toBe(422);
    expect((await get('/cms/reports/daily?date=2026-02-30')).statusCode).toBe(422);
    expect((await get(`/cms/reports/daily?date=${DAY}&extra=1`)).statusCode).toBe(422);
    expect((await get(`/cms/reports/daily?date=${addDays(istToday(), 1)}`)).statusCode).toBe(422);
    expect((await post(`/cms/reports/daily/${istToday()}/rebuild`, owner)).statusCode).toBe(422);
  });

  it('counts a day by IST midnight, converts recharge rupees to paise and splits by gateway and operator', async () => {
    await seedDay();
    const report = (await get(`/cms/reports/daily?date=${DAY}`)).json();
    expect(report).toMatchObject({ date: DAY, source: 'computed', owed: null, capturedAt: null });
    expect(report.figures).toEqual(expectedFigures);
    expect(report.gateways).toEqual([{ key: 'demo', count: 8, successCount: 4, successPaise: 87_000 }]);
    expect(report.operators).toEqual([
      { key: 'AIRTEL', count: 3, successCount: 1, successPaise: 19_900 },
      { key: 'JIO', count: 1, successCount: 1, successPaise: 1_050 },
    ]);
  });

  it('freezes a day once, keeps it when records change, and a super admin rebuild updates it with an audit row', async () => {
    await seedDay();
    const snapshots = app.get(DailySnapshotService);
    expect(await snapshots.capture(DAY, 'scheduler')).toBe(true);
    expect(await snapshots.capture(DAY, 'scheduler')).toBe(false);
    const [{ count }] = await dataSourceOf(app).query(`SELECT count(*)::int AS count FROM daily_money_snapshots`);
    expect(count).toBe(1);

    const frozen = (await get(`/cms/reports/daily?date=${DAY}`)).json();
    expect(frozen).toMatchObject({ source: 'snapshot', owed: null, rebuiltAt: null, figures: expectedFigures });

    // A late webhook settles the pending top-up: the frozen report doesn't move until someone rebuilds it.
    await dataSourceOf(app).query(`UPDATE wallet_topups SET status = 'success' WHERE status = 'pending'`);
    expect((await get(`/cms/reports/daily?date=${DAY}`)).json().figures.topups.pending).toBe(1);

    const rebuilt = await post(`/cms/reports/daily/${DAY}/rebuild`, owner);
    expect(rebuilt.statusCode).toBe(200);
    expect(rebuilt.json()).toMatchObject({
      source: 'snapshot',
      figures: { topups: { success: 5, pending: 0, successPaise: 91_000 } },
    });
    expect(rebuilt.json().rebuiltAt).toEqual(expect.any(String));
    expect((await get(`/cms/reports/daily?date=${DAY}`)).json().figures.topups.success).toBe(5);

    const audit = await dataSourceOf(app).getRepository(CmsAuditLog).findOneByOrFail({ action: 'report.rebuild' });
    expect(audit).toMatchObject({ entityType: 'daily_report', entityId: DAY, cmsUserEmail: owner.email });
    expect((audit.before as any).figures.topups.success).toBe(4);
    expect((audit.after as any).figures.topups.success).toBe(5);
  });

  it("captures yesterday with what users are owed, once, and the scheduler's repeat is a no-op", async () => {
    await createUserWithWallet(app, { balancePaise: 30_100 });
    await createUserWithWallet(app, { balancePaise: 5_000 });
    await dataSourceOf(app).query(`UPDATE wallets SET "heldBalance" = 900 WHERE balance = 30100`);

    const snapshots = app.get(DailySnapshotService);
    expect(await snapshots.captureYesterdayIfMissing()).toBe(true);
    expect(await snapshots.captureYesterdayIfMissing()).toBe(false);

    const report = (await get(`/cms/reports/daily?date=${addDays(istToday(), -1)}`)).json();
    expect(report.source).toBe('snapshot');
    expect(report.owed).toEqual({ balancePaise: 35_100, heldPaise: 900, capturedAt: expect.any(String) });
  });

  it('shows today live: tiles, 30-day series, splits, pending work and warnings', async () => {
    await createUserWithWallet(app, { balancePaise: 12_345 });
    const yesterdayNoonUtc = `${addDays(istToday(), -1)} 06:30:00`; // 12:00 IST yesterday
    for (let i = 0; i < 10; i += 1) await topup(10_000, 'success', yesterdayNoonUtc);
    await topup(25_000, 'success', "now() - interval '1 minute'", { sql: true });
    for (let i = 0; i < 5; i += 1) await topup(1_000, 'failed', "now() - interval '1 minute'", { sql: true });
    await topup(2_000, 'pending', "now() - interval '2 hours'", { sql: true });
    await topup(3_000, 'success', "now() - interval '1 minute'", { sql: true, flag: 'amount mismatch' });
    await recharge('49.00', 'PROCESSING', "now() - interval '2 hours'", { sql: true });
    await recharge('19.00', 'PENDING', "now() - interval '5 minutes'", { sql: true });

    const res = await get('/cms/dashboard');
    expect(res.statusCode).toBe(200);
    const d = res.json();
    expect(d.today).toBe(istToday());
    expect(d.owed).toEqual({ balancePaise: 12_345, heldPaise: 0, availablePaise: 12_345 });
    expect(d.series).toHaveLength(30);
    expect(d.series.at(-1)).toMatchObject({ date: istToday(), owedPaise: 12_345 });
    expect(d.figures.yesterday.topups).toMatchObject({ success: 10, successPaise: 100_000 });
    // The 2-hour-old pending top-up counts today only if it was created after IST midnight; assert what can't drift.
    expect(d.figures.today.topups).toMatchObject({ failed: 5 });
    expect(d.figures.sevenDayAverage.topupSuccessRate).toBe(100);
    expect(d.pending).toMatchObject({
      recharges: { under15m: 1, under1h: 0, under24h: 1, older: 0 },
      rechargesOverHour: 1,
      topups: 1,
      topupsOverHour: 1,
      flaggedLast7Days: 1,
    });
    expect(d.splits.gateways[0]).toMatchObject({ key: 'demo' });
    expect(d.warnings.map((w: { code: string }) => w.code)).toEqual(
      expect.arrayContaining([
        'recharges_pending_over_hour',
        'topups_pending_over_hour',
        'flagged_topups',
        'snapshot_missing',
      ]),
    );
    // 2 of 7 finished today (28.6%) against 100% over the last 7 days.
    expect(d.warnings.map((w: { code: string }) => w.code)).toContain('topup_rate_drop');
  });

  it('renders an empty dashboard with no data', async () => {
    const d = (await get('/cms/dashboard')).json();
    expect(d.figures.today.topups.successRate).toBeNull();
    expect(d.series.every((p: { topupSuccessPaise: number }) => p.topupSuccessPaise === 0)).toBe(true);
    expect(d.warnings.map((w: { code: string }) => w.code)).toEqual(['snapshot_missing']);
  });
});
