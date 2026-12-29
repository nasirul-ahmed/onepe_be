import { istToday } from '@modules/back-office/back-office-sql';
import { DashboardService } from '@modules/back-office/dashboard.service';
import { addDays } from '@modules/back-office/metrics.service';
import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardProofService } from '@modules/rewards/reward-proof.service';
import { RewardsScheduler } from '@modules/rewards/rewards.scheduler';
import { ScratchCardsService } from '@modules/rewards/scratch-cards.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { createTestApp } from './support/app';
import { LoggedInUser, loginAs } from './support/auth';
import { seedCampaign, seedPrize } from './support/catalogue';
import { cmsAuth, cmsLogin, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, truncateAllTables } from './support/db';
import { addOrder, claimInvite, expectBooksToMatch, inviteCodeOf, payAsFriend } from './support/rewards';

/** RW3: how much was given, to whom, and the nightly proof. */
describe('Reward reports', () => {
  let app: NestFastifyApplication;
  let inviter: LoggedInUser;
  let friend: LoggedInUser;
  let admin: Record<string, string>;
  const today = istToday();

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app?.close();
  });
  /** The inviter got ₹5 for a friend and ₹7 from a card; the friend has an unopened ₹7 card. */
  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
    await seedCampaign(app, RewardTrigger.INVITE);
    await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
    await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
    [inviter, friend] = [await loginAs(app), await loginAs(app)];
    await claimInvite(app, friend, await inviteCodeOf(app, inviter));
    await payAsFriend(app, friend.userId);
    const cards = app.get(ScratchCardsService);
    const card = await cards.giveFor(RewardTrigger.FIRST_RECHARGE, await addOrder(app, inviter.userId));
    await cards.scratch(inviter.userId, card!.id);
    await cards.sweep();
    admin = cmsAuth(await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email));
  });

  const sql = (query: string, params: unknown[] = []) => dataSourceOf(app).query(query, params);
  const get = async (url: string) => (await app.inject({ method: 'GET', url, headers: admin })).json();
  const report = (from: string, to: string, extra = '') => get(`/cms/reports/rewards?from=${from}&to=${to}${extra}`);
  const movePayouts = async (moment: string) => {
    await sql(`ALTER TABLE reward_account_entries DISABLE TRIGGER USER`);
    await sql(`UPDATE reward_account_entries SET "createdAt" = $1 WHERE kind IN ('scratch_card', 'invite')`, [moment]);
    await sql(`ALTER TABLE reward_account_entries ENABLE TRIGGER USER`);
  };

  it('shows what was paid, what is waiting, what it cost and who got most', async () => {
    expect(await report(today, today)).toMatchObject({
      paid: { count: 2, paise: 1_200, users: 1 },
      byTrigger: [
        { trigger: 'FIRST_RECHARGE', count: 1, paise: 700, users: 1 },
        { trigger: 'INVITE', count: 1, paise: 500, users: 1 },
      ],
      waitingNow: { cards: { count: 1, paise: 700 }, invites: { count: 0, paise: 0 } },
      expired: { count: 0, paise: 0 },
      newCustomers: 2,
      costPerNewCustomerPaise: 600,
      paymentsPaise: 40_000,
      shareOfPayments: 3,
      topUsers: [{ userId: inviter.userId, phone: inviter.phone, count: 2, paise: 1_200 }],
    });
    expect(await report(today, today, '&trigger=INVITE')).toMatchObject({
      paid: { count: 1, paise: 500 },
      waitingNow: { cards: { count: 0 } },
    });

    await sql(`UPDATE scratch_cards SET "expiresAt" = now() WHERE "scratchedAt" IS NULL`);
    await app.get(ScratchCardsService).expireOld();
    expect(await report(today, today)).toMatchObject({
      waitingNow: { cards: { count: 0, paise: 0 } },
      expired: { count: 1, paise: 700 },
    });
    await expectBooksToMatch(app);
  });

  it.each([
    ['an ordinary midnight', '2026-12-09T18:30:00Z', '2026-12-09', '2026-12-10'],
    ['1 April', '2026-03-31T18:30:00Z', '2026-03-31', '2026-04-01'],
  ])('days change at midnight in India: %s', async (_, midnight, dayBefore, dayAfter) => {
    await movePayouts(new Date(Date.parse(midnight) - 1).toISOString());
    expect((await report(dayBefore, dayBefore)).paid.paise).toBe(1_200);
    expect((await report(dayAfter, dayAfter)).paid.paise).toBe(0);
    await movePayouts(midnight);
    expect((await report(dayBefore, dayBefore)).paid.paise).toBe(0);
    expect((await report(dayAfter, dayAfter)).paid.paise).toBe(1_200);
    expect((await report(dayBefore, dayAfter)).paid.paise).toBe(1_200);
  });

  it('refuses impossible date ranges and empty days are not an error', async () => {
    const status = async (from: string, to: string) =>
      (await app.inject({ method: 'GET', url: `/cms/reports/rewards?from=${from}&to=${to}`, headers: admin }))
        .statusCode;
    expect(await status(today, addDays(today, -1))).not.toBe(200);
    expect(await status(addDays(today, -400), today)).not.toBe(200);
    expect(await report('2020-01-01', '2020-01-31')).toMatchObject({
      paid: { count: 0, paise: 0, users: 0 },
      costPerNewCustomerPaise: null,
      shareOfPayments: null,
      topUsers: [],
    });
  });

  it('exports every paid reward; editors can’t, and the export is logged', async () => {
    const url = `/cms/reports/rewards/export?from=${today}&to=${today}`;
    const reply = await app.inject({ method: 'GET', url, headers: admin });
    expect(reply.headers['content-type']).toContain('text/csv');
    const lines = reply.body.trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(',FIRST_RECHARGE,');
    expect(lines[2]).toMatch(/,INVITE,.*,5\.00,500,INV_/);
    const editor = cmsAuth(await cmsLogin(app, (await createCmsUser(app, CMSRole.EDITOR)).email));
    expect((await app.inject({ method: 'GET', url, headers: editor })).statusCode).toBe(403);
    expect(await sql(`SELECT count(*)::int AS n FROM cms_audit_log WHERE action = 'export.rewards'`)).toEqual([
      { n: 1 },
    ]);
  });

  it('shows one customer’s rewards against the yearly limit', async () => {
    expect(await get(`/cms/customers/${inviter.userId}/rewards`)).toMatchObject({
      everPaise: 1_200,
      thisYearPaise: 1_200,
      unopenedPaise: 0,
      yearlyLimitPaise: 200_000,
      items: [
        { type: 'card', trigger: 'FIRST_RECHARGE', status: 'opened', amountPaise: 700 },
        { type: 'invite', trigger: 'INVITE', status: 'paid', amountPaise: 500, title: `Invited ${friend.phone}` },
      ],
    });
    await movePayouts('2020-06-01T00:00:00Z');
    expect(await get(`/cms/customers/${inviter.userId}/rewards`)).toMatchObject({ everPaise: 1_200, thisYearPaise: 0 });
    expect(await get(`/cms/customers/${friend.userId}/rewards`)).toMatchObject({
      everPaise: 0,
      unopenedPaise: 700,
      items: [{ status: 'ready' }],
    });
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect(
      (await app.inject({ method: 'GET', url: `/cms/customers/${unknown}/rewards`, headers: admin })).statusCode,
    ).toBe(404);
  });

  it('the dashboard and the daily report show rewards given', async () => {
    app.get(DashboardService).clearCache();
    expect((await get('/cms/dashboard')).rewards).toEqual({ todayPaise: 1_200, yesterdayPaise: 0, sevenDaysPaise: 0 });
    expect((await get(`/cms/reports/daily?date=${today}`)).rewardsPaidPaise).toBe(1_200);
    expect((await get(`/cms/reports/daily?date=${addDays(today, -1)}`)).rewardsPaidPaise).toBe(0);
  });

  describe('Nightly proof', () => {
    const alerts = () => sql(`SELECT summary, severity FROM cms_owner_alerts WHERE kind = 'reward_account.mismatch'`);
    const damage = async (statement: string) => {
      await sql(`ALTER TABLE reward_account_entries DISABLE TRIGGER USER`);
      await sql(statement);
      await sql(`ALTER TABLE reward_account_entries ENABLE TRIGGER USER`);
    };

    it('finds nothing in good books', async () => {
      await app.get(RewardsScheduler).prove();
      expect(await alerts()).toEqual([]);
    });

    it.each([
      ['a wrong balance', `UPDATE reward_account SET "balancePaise" = "balancePaise" + 100`, /balance differs.*₹1\.00/],
      ['money set aside for no card', `UPDATE reward_account SET "reservedPaise" = 900`, /set aside differs.*₹2\.00/],
      ['a reward without its movement', `DELETE FROM reward_account_entries WHERE kind = 'invite'`, /matching.*: 1/],
      [
        'a wrong amount',
        `UPDATE transactions SET amount = 501 WHERE amount = 500 AND provider = 'REWARD'`,
        /matching.*: 1/,
      ],
      [
        'a movement without its reward',
        `UPDATE transactions SET provider = 'X' WHERE provider = 'REWARD'`,
        /matching.*: 2/,
      ],
    ])('reports %s, once a day, and changes nothing', async (_, statement, message) => {
      await damage(statement);
      const before = await sql(`SELECT * FROM reward_account`);
      const scheduler = app.get(RewardsScheduler);
      await Promise.all([scheduler.prove(), scheduler.prove()]);
      expect(await alerts()).toEqual([{ severity: 'error', summary: expect.stringMatching(message) }]);
      expect(await sql(`SELECT * FROM reward_account`)).toEqual(before);
      expect(await app.get(RewardProofService).differences()).not.toHaveLength(0);
    });
  });
});
