import { istToday } from '@modules/back-office/back-office-sql';
import { BankChecksService } from '@modules/back-office/bank-checks.service';
import { DashboardService } from '@modules/back-office/dashboard.service';
import { addDays } from '@modules/back-office/metrics.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { cmsAuth, cmsLogin, CmsSession, createCmsUser } from './support/cms';
import { clearRedisState, createUserWithWallet, dataSourceOf, truncateAllTables } from './support/db';

/**
 * Back office BO4: the daily bank check. A fixed past IST day; its snapshot and top-ups are seeded directly
 * (preconditions only); everything under test goes through the real routes and services.
 */
describe('Back office BO4: daily bank check', () => {
  let app: NestFastifyApplication;
  let owner: CmsSession;
  let admin: CmsSession;
  let admin2: CmsSession;
  let viewer: CmsSession;
  let userId: string;
  let walletId: string;

  const DAY = '2026-11-10';
  const OWED = 1_000_000; // ₹10,000 owed to users at the end of DAY
  /** 12:30 IST on the day after DAY (07:00 UTC). */
  const AFTER_NOON = Date.parse(`${addDays(DAY, 1)}T07:00:00Z`);
  /** 09:30 IST on the day after DAY. */
  const BEFORE_NOON = Date.parse(`${addDays(DAY, 1)}T04:00:00Z`);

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
    admin2 = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
    viewer = await cmsLogin(app, (await createCmsUser(app, CMSRole.VIEWER)).email);
    const created = await createUserWithWallet(app);
    userId = created.user.id;
    walletId = created.wallet.id;
    // Cashfree pays out two days after a top-up; demo has no settings row, so it gets the default (1 day).
    await sql(
      `INSERT INTO payment_gateways (name, "isActive", config)
       VALUES ('cashfree', true, $1::jsonb)
       ON CONFLICT (name) DO UPDATE SET config = EXCLUDED.config`,
      [
        JSON.stringify({
          version: 1,
          limits: { minAmountPaise: 100, maxAmountPaise: 5_000_000 },
          checkout: { paymentMethods: [] },
          settlement: { delayDays: 2 },
        }),
      ],
    );
  });

  const sql = (q: string, params: unknown[] = []) => dataSourceOf(app).query(q, params);
  const get = (url: string, s: CmsSession = admin) => app.inject({ method: 'GET', url, headers: cmsAuth(s) });
  const post = (url: string, s: CmsSession, payload: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url, headers: cmsAuth(s), payload });
  const patch = (url: string, s: CmsSession, payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url, headers: cmsAuth(s), payload });

  /** Owed counted `capturedMinutesAfter` after the IST day ended (18:30 UTC), as the hourly job does at 00:05. */
  async function snapshot(day: string, owed: number | null = OWED, capturedMinutesAfter = 5) {
    await sql(
      `INSERT INTO daily_money_snapshots (date, "owedToUsersPaise", "heldPaise", "owedCapturedAt", "topupCount",
         "topupSuccessCount", "topupFailedCount", "topupRefundedCount", "topupPendingCount", "topupSuccessPaise",
         "rechargeCount", "rechargeSuccessCount", "rechargeFailedCount", "rechargePendingCount", "rechargeSuccessPaise",
         "flaggedTopupCount", "newUsers", "activeUsers", "capturedBy")
       VALUES ($1::date, $2, $3,
               CASE WHEN $2::bigint IS NULL THEN NULL
                    ELSE (($1::date + time '18:30') + make_interval(mins => $4)) AT TIME ZONE 'UTC' END,
               0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 'test')`,
      [day, owed, owed === null ? null : 5_000, capturedMinutesAfter],
    );
  }

  /**
   * A top-up and, when it succeeded, its wallet credit (the ledger `load:` entry), as the payments service writes
   * them. `creditUtc` is naive UTC text; by default 12:00 IST on `day` (06:30 UTC).
   */
  async function topup(gateway: string, day: string, amountPaise: number, status = 'success', creditUtc?: string) {
    const id = randomUUID();
    const at = creditUtc ?? `${day} 06:30:00`;
    await sql(
      `INSERT INTO wallet_topups (id, "referenceId", "userId", amount, gateway, status, "gatewayOrderId",
                                  "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamp, now())`,
      [id, `TOPUP_${id.slice(0, 8)}`, userId, amountPaise, gateway, status, `order_${id}`, at],
    );
    if (status !== 'success') return;
    await sql(
      `INSERT INTO wallet_ledger ("walletId", amount, type, "balanceAfter", "referenceId", "idempotencyKey", "createdAt")
       VALUES ($1, $2, 'credit', $2, $3, $4, $5::timestamp)`,
      [walletId, amountPaise, id, `load:${id}`, at],
    );
  }

  /** Cashfree: DAY and DAY−1 unpaid (2 days); demo: only DAY (1 day). Unpaid total ₹500 + ₹300 + ₹100 = ₹900. */
  async function seedTopups() {
    await topup('cashfree', DAY, 50_000);
    await topup('cashfree', addDays(DAY, -1), 30_000);
    await topup('cashfree', addDays(DAY, -2), 70_000); // paid in by now
    await topup('cashfree', DAY, 9_000, 'failed'); // never money
    await topup('demo', DAY, 10_000);
    await topup('demo', addDays(DAY, -1), 20_000); // paid in by now
  }
  const UNSETTLED = 90_000;
  /** The bank balance at which the account exactly covers what is owed. */
  const EXACT = OWED - UNSETTLED;

  const alerts = async () => sql(`SELECT kind, severity, summary FROM cms_owner_alerts ORDER BY "createdAt"`);

  it('roles: super admins and admins read and record; only super admins correct; others get 403', async () => {
    await snapshot(DAY);
    for (const s of [viewer]) {
      expect((await get(`/cms/bank-checks/day?date=${DAY}`, s)).statusCode).toBe(403);
      expect((await get('/cms/bank-checks/history', s)).statusCode).toBe(403);
      expect((await post('/cms/bank-checks', s, { date: DAY, bankClosingPaise: OWED })).statusCode).toBe(403);
    }
    expect((await get(`/cms/bank-checks/day?date=${DAY}`, admin)).statusCode).toBe(200);
    expect((await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED })).statusCode).toBe(201);
    const correction = { bankClosingPaise: OWED + 1, reason: 'Typed the wrong statement line' };
    expect((await patch(`/cms/bank-checks/${DAY}`, admin, correction)).statusCode).toBe(403);
    expect((await patch(`/cms/bank-checks/${DAY}`, owner, correction)).statusCode).toBe(200);
  });

  it("the day view: owed from the snapshot, and gateway money not paid in yet per each gateway's settlement days", async () => {
    await snapshot(DAY);
    await seedTopups();
    const res = await get(`/cms/bank-checks/day?date=${DAY}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      date: DAY,
      checkable: true,
      reason: null,
      owed: { balancePaise: OWED, heldPaise: 5_000 },
      unsettled: {
        totalPaise: UNSETTLED,
        byGateway: [
          { gateway: 'cashfree', delayDays: 2, paise: 80_000, count: 2 },
          { gateway: 'demo', delayDays: 1, paise: 10_000, count: 1 },
        ],
      },
      tolerancePaise: 0,
      check: null,
    });
  });

  it('a balance that covers what is owed is ok: recorded once, audited, no alert; the day report is locked', async () => {
    await snapshot(DAY);
    await seedTopups();
    const res = await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: EXACT, note: 'HDFC statement' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      date: DAY,
      bankClosingPaise: EXACT,
      owedToUsersPaise: OWED,
      unsettledEstimatePaise: UNSETTLED,
      gapPaise: 0,
      status: 'ok',
      note: 'HDFC statement',
      explanation: null,
    });
    expect(await alerts()).toEqual([]);
    expect(
      await sql(`SELECT 1 FROM cms_audit_log WHERE action = 'bank_check.record' AND "entityId" = $1`, [DAY]),
    ).toHaveLength(1);

    // A second entry is refused; correcting is a super admin's audited edit.
    const again = await post('/cms/bank-checks', admin2, { date: DAY, bankClosingPaise: EXACT + 5 });
    expect(again.statusCode).toBe(409);
    expect(again.json().message).toMatch(/already checked/);

    // The checked day's snapshot is locked.
    expect((await get(`/cms/reports/daily?date=${DAY}`)).json()).toMatchObject({
      source: 'snapshot',
      bankChecked: true,
    });
    const rebuild = await post(`/cms/reports/daily/${DAY}/rebuild`, owner);
    expect(rebuild.statusCode).toBe(409);
    expect(rebuild.json().message).toMatch(/bank-checked/);
  });

  it('a shortfall is a mismatch: an explanation is required, and the owner is alerted', async () => {
    await snapshot(DAY);
    await seedTopups();
    const short = { date: DAY, bankClosingPaise: EXACT - 1 }; // one paisa short
    const unexplained = await post('/cms/bank-checks', admin, short);
    expect(unexplained.statusCode).toBe(422);
    expect(await sql(`SELECT 1 FROM daily_bank_checks`)).toHaveLength(0);

    const res = await post('/cms/bank-checks', admin, { ...short, explanation: 'Gateway payout delayed; ticket CF-7' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      status: 'mismatch',
      gapPaise: -1,
      explanation: 'Gateway payout delayed; ticket CF-7',
    });
    expect(await alerts()).toEqual([
      expect.objectContaining({
        kind: 'bank_check.mismatch',
        severity: 'error',
        summary: expect.stringMatching(/short by ₹0\.01/),
      }),
    ]);
  });

  it('the estimate goes by wallet credit time: across IST midnight, up to the moment owed was counted', async () => {
    await snapshot(DAY); // owed counted at 00:05 IST on the next day (18:35 UTC on DAY)
    await topup('demo', DAY, 1_000, 'success', `${DAY} 18:29:00`); // 23:59 IST on DAY: not paid out yet
    await topup('demo', DAY, 2_000, 'success', `${DAY} 18:32:00`); // 00:02 IST next day, before owed was counted
    await topup('demo', DAY, 4_000, 'success', `${DAY} 18:40:00`); // created on DAY, credited after owed was counted
    await topup('demo', addDays(DAY, -1), 8_000, 'success', `${addDays(DAY, -1)} 18:29:00`); // DAY−1: paid out (1 day)
    await topup('demo', DAY, 16_000, 'success', `${addDays(DAY, -1)} 18:31:00`); // 00:01 IST on DAY: counts
    const view = (await get(`/cms/bank-checks/day?date=${DAY}`)).json();
    expect(view.unsettled).toEqual({
      totalPaise: 19_000,
      byGateway: [{ gateway: 'demo', delayDays: 1, paise: 19_000, count: 3 }],
    });
  });

  it('owed counted more than 2 hours after the day ended cannot be compared', async () => {
    await snapshot(DAY, OWED, 10 * 60); // counted at 10:00 IST the next day
    const view = (await get(`/cms/bank-checks/day?date=${DAY}`)).json();
    expect(view).toMatchObject({
      checkable: false,
      reason: expect.stringMatching(/counted 10 hours after the day ended/),
    });
    expect((await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED })).statusCode).toBe(409);
    const history = await app.get(BankChecksService).history(AFTER_NOON);
    expect(history.days[0]).toMatchObject({ date: DAY, state: 'no_figure' });
  });

  it('a check and a rebuild of the same day at once: the check is kept and the day ends up locked', async () => {
    await snapshot(DAY);
    const [record, rebuild] = await Promise.all([
      post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED }),
      post(`/cms/reports/daily/${DAY}/rebuild`, owner),
    ]);
    expect(record.statusCode).toBe(201);
    expect([200, 409]).toContain(rebuild.statusCode); // the rebuild ran first, or found the day checked
    const again = await post(`/cms/reports/daily/${DAY}/rebuild`, owner);
    expect(again.statusCode).toBe(409);
    expect(await sql(`SELECT "owedToUsersPaise" FROM daily_money_snapshots WHERE date = $1`, [DAY])).toEqual([
      { owedToUsersPaise: String(OWED) },
    ]);
  });

  it('a surplus is ok: the company money above what is owed needs no explanation', async () => {
    await snapshot(DAY);
    const res = await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED + 250_000 });
    expect(res.json()).toMatchObject({ status: 'ok', gapPaise: 250_000, unsettledEstimatePaise: 0 });
  });

  it('two people saving the same day at once: one entry is kept, the other is refused', async () => {
    await snapshot(DAY);
    const results = await Promise.all([
      post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED }),
      post('/cms/bank-checks', admin2, { date: DAY, bankClosingPaise: OWED + 7 }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await sql(`SELECT 1 FROM daily_bank_checks`)).toHaveLength(1);
  });

  it('a super admin corrects an entry with a reason: re-compared against the same figures, audited, owner alerted', async () => {
    await snapshot(DAY);
    await seedTopups();
    await post('/cms/bank-checks', admin, {
      date: DAY,
      bankClosingPaise: EXACT - 100,
      explanation: 'Statement not final yet',
    });
    // The settlement setting changes afterwards: a correction still compares with the figures stored on the check.
    await sql(
      `UPDATE payment_gateways SET config = jsonb_set(config, '{settlement,delayDays}', '0') WHERE name = 'cashfree'`,
    );

    expect((await patch(`/cms/bank-checks/${DAY}`, owner, { bankClosingPaise: EXACT })).statusCode).toBe(422); // no reason
    const res = await patch(`/cms/bank-checks/${DAY}`, owner, {
      bankClosingPaise: EXACT,
      reason: 'Final statement arrived',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ok',
      gapPaise: 0,
      unsettledEstimatePaise: UNSETTLED,
      explanation: null,
    });
    expect(res.json().correctedAt).toEqual(expect.any(String));

    const [audit] = await sql(`SELECT "before", "after" FROM cms_audit_log WHERE action = 'bank_check.correct'`);
    expect(audit.before).toMatchObject({ bankClosingPaise: EXACT - 100, status: 'mismatch' });
    expect(audit.after).toMatchObject({ bankClosingPaise: EXACT, status: 'ok', reason: 'Final statement arrived' });
    expect((await alerts()).map((a: { kind: string }) => a.kind)).toEqual([
      'bank_check.mismatch',
      'bank_check.corrected',
    ]);

    const missing = await patch(`/cms/bank-checks/${addDays(DAY, -5)}`, owner, {
      bankClosingPaise: 1,
      reason: 'No such entry here',
    });
    expect(missing.statusCode).toBe(404);
    expect(
      (await patch('/cms/bank-checks/2026-02-30', owner, { bankClosingPaise: 1, reason: 'Not a real calendar day' }))
        .statusCode,
    ).toBe(422);
  });

  it('days that cannot be checked: no snapshot, no owed figure, today or later', async () => {
    const noSnapshot = await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED });
    expect(noSnapshot.statusCode).toBe(409);
    expect(noSnapshot.json().message).toMatch(/isn't frozen yet/);

    await snapshot(DAY, null);
    const view = (await get(`/cms/bank-checks/day?date=${DAY}`)).json();
    expect(view).toMatchObject({ checkable: false, owed: null, reason: expect.stringMatching(/frozen late/) });
    expect((await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED })).statusCode).toBe(409);

    expect((await post('/cms/bank-checks', admin, { date: istToday(), bankClosingPaise: OWED })).statusCode).toBe(422);
    expect((await get(`/cms/bank-checks/day?date=${addDays(istToday(), 1)}`)).statusCode).toBe(422);
    expect((await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: -1 })).statusCode).toBe(422);
    expect((await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: 1.5 })).statusCode).toBe(422);
  });

  it('a day not checked by noon IST the next day raises one owner alert, however many instances and runs', async () => {
    const service = app.get(BankChecksService);
    await snapshot(DAY);
    expect(await service.remindIfYesterdayUnchecked(BEFORE_NOON)).toBe(false);

    const runs = await Promise.all([1, 2, 3].map(() => service.remindIfYesterdayUnchecked(AFTER_NOON)));
    expect(runs.filter(Boolean)).toHaveLength(1);
    expect(await service.remindIfYesterdayUnchecked(AFTER_NOON + 3_600_000)).toBe(false);
    expect(await alerts()).toEqual([
      expect.objectContaining({ kind: 'bank_check.overdue', summary: expect.stringMatching(new RegExp(`${DAY} yet`)) }),
    ]);
  });

  it('no reminder once the day is checked; a day with no figure is reported as not checkable', async () => {
    const service = app.get(BankChecksService);
    await snapshot(DAY);
    await post('/cms/bank-checks', admin, { date: DAY, bankClosingPaise: OWED });
    expect(await service.remindIfYesterdayUnchecked(AFTER_NOON)).toBe(false);

    const nextDay = addDays(DAY, 1);
    await snapshot(nextDay, null);
    expect(await service.remindIfYesterdayUnchecked(AFTER_NOON + 86_400_000)).toBe(true);
    expect((await alerts()).pop()).toMatchObject({ summary: expect.stringMatching(/can't be done: .*frozen late/) });
  });

  it('history counts unchecked days since checks began; yesterday only once it is due', async () => {
    const service = app.get(BankChecksService);
    for (const d of [addDays(DAY, -3), addDays(DAY, -2), addDays(DAY, -1), DAY]) await snapshot(d);
    await post('/cms/bank-checks', admin, { date: addDays(DAY, -2), bankClosingPaise: OWED }); // checks begin here

    const morning = await service.history(BEFORE_NOON);
    expect(morning.days.slice(0, 4)).toEqual([
      { date: DAY, state: 'not_checked', gapPaise: null },
      { date: addDays(DAY, -1), state: 'not_checked', gapPaise: null },
      { date: addDays(DAY, -2), state: 'ok', gapPaise: 0 },
      { date: addDays(DAY, -3), state: 'not_checked', gapPaise: null }, // before checks began: not counted
    ]);
    expect(morning.days[4]).toMatchObject({ state: 'no_snapshot' });
    expect(morning.daysNotChecked).toBe(1);
    expect((await service.history(AFTER_NOON)).daysNotChecked).toBe(2);
  });

  it('dashboard: a short day and unchecked days show as warnings, without amounts', async () => {
    const yesterday = addDays(istToday(), -1);
    await snapshot(yesterday);
    await post('/cms/bank-checks', admin, {
      date: yesterday,
      bankClosingPaise: OWED - 10,
      explanation: 'Refund batch went out',
    });
    const res = await get('/cms/dashboard', viewer);
    expect(res.statusCode).toBe(200);
    expect(res.json().bankCheck).toEqual({
      daysNotChecked: 0,
      last: { date: yesterday, status: 'mismatch' },
      shortDays: [yesterday],
    });
    expect(res.json().warnings).toContainEqual(
      expect.objectContaining({ code: 'bank_check_mismatch', severity: 'error' }),
    );
  });
});
