import { istToday } from '@modules/back-office/back-office-sql';
import { DailySnapshotService } from '@modules/back-office/daily-snapshot.service';
import { addDays, MetricsService } from '@modules/back-office/metrics.service';
import { Referral } from '@modules/database/entities/referral.entity';
import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { ScratchCard } from '@modules/database/entities/scratch-card.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { RewardAccount1799100000000 } from '@modules/database/migrations/1799100000000-RewardAccount';
import { RewardRules1799200000000 } from '@modules/database/migrations/1799200000000-RewardRules';
import { RewardAccountRefused, RewardAccountService } from '@modules/reward-account/reward-account.service';
import { InvitesService } from '@modules/rewards/invites.service';
import { RewardsScheduler } from '@modules/rewards/rewards.scheduler';
import { ScratchCardsService } from '@modules/rewards/scratch-cards.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { seedCampaign, seedPrize } from './support/catalogue';
import { cmsAuth, cmsLogin, CmsSession, createCmsUser } from './support/cms';
import { clearRedisState, createUserWithWallet, dataSourceOf, truncateAllTables } from './support/db';
import { claimInvite, expectBooksToMatch, inviteCodeOf, payAsFriend, referralOf } from './support/rewards';

/** The company rewards account: every reward leaves it by exactly what the user receives. */
describe('Rewards account', () => {
  let app: NestFastifyApplication;
  let account: RewardAccountService;

  beforeAll(async () => {
    app = await createTestApp();
    account = app.get(RewardAccountService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await expectBooksToMatch(app);
  });

  const sql = (q: string, params: unknown[] = []) => dataSourceOf(app).query(q, params);
  const balances = async () => {
    const [row] = await sql(
      `SELECT "balancePaise"::int AS balance, "reservedPaise"::int AS reserved FROM reward_account`,
    );
    return row as { balance: number; reserved: number };
  };
  const setAccount = async (paise: number) => {
    await sql(`ALTER TABLE reward_account_entries DISABLE TRIGGER USER`);
    await sql(`DELETE FROM reward_account_entries`);
    await sql(`ALTER TABLE reward_account_entries ENABLE TRIGGER USER`);
    await sql(`UPDATE reward_account SET "balancePaise" = 0, "reservedPaise" = 0`);
    if (paise) await addMoney(paise);
  };
  const addMoney = (amountPaise: number, bankReference: string = randomUUID()) =>
    dataSourceOf(app).transaction((m) =>
      account.addMoney(m, { moneyActionId: randomUUID(), amountPaise, bankReference, note: 'test' }),
    );

  /** A user whose first recharge just succeeded, without going through the provider. */
  async function payingUser() {
    const { user } = await createUserWithWallet(app);
    const id = `SO_${randomUUID()}`;
    await dataSourceOf(app).getRepository(ServiceOrder).insert({
      id,
      userId: user.id,
      transactionId: id,
      serviceType: ServiceType.DTH,
      status: ServiceOrderStatus.SUCCESS,
      targetIdentifier: '1',
      amount: 200,
      completedAt: new Date(),
    });
    return { userId: user.id, orderId: id };
  }
  const giveCard = async () => {
    const { userId, orderId } = await payingUser();
    const card = await app.get(ScratchCardsService).giveFor(RewardTrigger.FIRST_RECHARGE, orderId);
    return { userId, card };
  };
  async function seedCards(accountPaise: number) {
    await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
    await seedPrize(app, RewardTrigger.FIRST_RECHARGE); // ₹7
    await setAccount(accountPaise);
  }

  describe('Paying rewards', () => {
    it('sets a card’s money aside, then moves it to the user once', async () => {
      await seedCards(10_000);
      const { userId, card } = await giveCard();
      expect(await balances()).toEqual({ balance: 10_000, reserved: 700 });

      const cards = app.get(ScratchCardsService);
      await Promise.all(Array.from({ length: 8 }, () => cards.scratch(userId, card!.id)));
      expect(await balances()).toEqual({ balance: 9_300, reserved: 0 });
      expect(
        await sql(
          `SELECT kind, "amountPaise"::int AS amount, "balanceAfterPaise"::int AS after, "sourceId", "userId"
             FROM reward_account_entries WHERE kind = 'scratch_card'`,
        ),
      ).toEqual([{ kind: 'scratch_card', amount: -700, after: 9_300, sourceId: card!.id, userId }]);
    });

    it('20 cards at once with money for 10 gives exactly 10, and all 10 can be opened', async () => {
      await seedCards(7_000);
      // A second reward type has its own campaign lock, so only the account's own rule can stop an overrun.
      await dataSourceOf(app).getRepository(RewardCampaign).insert({
        trigger: RewardTrigger.FIRST_TOPUP,
        isActive: true,
        minAmountPaise: 10_000,
        budgetPaise: 100_000,
      });
      await seedPrize(app, RewardTrigger.FIRST_TOPUP);
      const payments = [];
      for (let i = 0; i < 10; i++) {
        const { userId, orderId } = await payingUser();
        const [topup] = await sql(
          `INSERT INTO wallet_topups ("userId", amount, gateway, "referenceId", status)
           VALUES ($1, 50000, 'demo', $2, 'success') RETURNING id`,
          [userId, randomUUID()],
        );
        payments.push([RewardTrigger.FIRST_RECHARGE, orderId] as const, [RewardTrigger.FIRST_TOPUP, topup.id] as const);
      }
      const cards = app.get(ScratchCardsService);
      const given = await Promise.all(payments.map(([trigger, id]) => cards.giveFor(trigger, id)));
      expect(given.filter(Boolean)).toHaveLength(10);
      expect(await balances()).toEqual({ balance: 7_000, reserved: 7_000 });

      await Promise.all(given.filter(Boolean).map((card) => cards.scratch(card!.userId, card!.id)));
      expect(await balances()).toEqual({ balance: 0, reserved: 0 });
    });

    it('an empty account gives no card; the sweep gives it once money is added', async () => {
      await seedCards(0);
      const { card } = await giveCard();
      expect(card).toBeNull();
      const [{ spent }] = await sql(`SELECT "spentPaise" AS spent FROM reward_campaigns`);
      expect(spent).toBe(0);
      await addMoney(1_000);
      expect(await app.get(ScratchCardsService).sweep()).toBe(1);
    });

    it.each([
      ['setting the money aside', 'reserve'],
      ['paying', 'pay'],
    ] as const)('a crash while %s leaves nothing behind, and trying again works', async (_, step) => {
      await seedCards(10_000);
      const cards = app.get(ScratchCardsService);
      const { userId, orderId } = await payingUser();
      const real = account[step].bind(account) as (...args: unknown[]) => Promise<void>;
      const crashOnce = () =>
        jest.spyOn(account, step).mockImplementationOnce((async (...args: unknown[]) => {
          await real(...args); // the money has moved…
          throw new Error('crash'); // …and then the server dies
        }) as never);

      if (step === 'reserve') {
        crashOnce();
        await expect(cards.giveFor(RewardTrigger.FIRST_RECHARGE, orderId)).rejects.toThrow('crash');
        expect(await balances()).toEqual({ balance: 10_000, reserved: 0 });
        expect(await dataSourceOf(app).getRepository(ScratchCard).count()).toBe(0);
      }
      const card = await cards.giveFor(RewardTrigger.FIRST_RECHARGE, orderId);
      if (step === 'pay') {
        crashOnce();
        await expect(cards.scratch(userId, card!.id)).rejects.toThrow('crash');
        expect(await balances()).toEqual({ balance: 10_000, reserved: 700 });
      }
      await cards.scratch(userId, card!.id);
      expect(await balances()).toEqual({ balance: 9_300, reserved: 0 });
    });

    describe('Invites', () => {
      it('friends of different inviters at once never overdraw the account; everyone joins', async () => {
        await seedCampaign(app, RewardTrigger.INVITE);
        await setAccount(1_200); // two rewards of ₹5
        const pairs = [];
        for (let i = 0; i < 4; i++)
          pairs.push({ code: await inviteCodeOf(app, await loginAs(app)), friend: await loginAs(app) });
        const replies = await Promise.all(pairs.map(({ friend, code }) => claimInvite(app, friend, code)));
        expect(replies.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
        await Promise.all(pairs.map(({ friend }) => payAsFriend(app, friend.userId)));
        expect(await balances()).toEqual({ balance: 200, reserved: 0 });
        expect(await dataSourceOf(app).getRepository(Referral).count()).toBe(4);
        const [{ spent }] = await sql(`SELECT "spentPaise" AS spent FROM reward_campaigns`);
        expect(spent).toBe(1_000);
      });

      it('without enough money nothing is promised; an earned invite waits and is paid once money is added', async () => {
        await seedCampaign(app, RewardTrigger.INVITE);
        await setAccount(100);
        const [inviter, friend] = [await loginAs(app), await loginAs(app)];
        const mine = await app.inject({ method: 'GET', url: '/invites/me', headers: authHeader(inviter.accessToken) });
        expect(mine.json().rewardPaise).toBe(0); // no promise that can't be kept
        expect((await claimInvite(app, friend, mine.json().code)).statusCode).toBe(200);
        await payAsFriend(app, friend.userId);
        expect(await app.get(InvitesService).sweep()).toBe(0);
        expect(await balances()).toEqual({ balance: 100, reserved: 0 });
        expect(await referralOf(app, friend)).toMatchObject({ status: 'earned', rewardPaise: 0 });
        expect(await sql(`SELECT balance::int FROM wallets WHERE balance > 0`)).toEqual([]);

        await addMoney(1_000);
        expect(await app.get(InvitesService).sweep()).toBe(1);
        expect(await balances()).toEqual({ balance: 600, reserved: 0 });
      });
    });

    it('cards, payments and withdrawals all at once: no deadlock, and the books match', async () => {
      await seedCards(20_000);
      await seedCampaign(app, RewardTrigger.INVITE); // adds ₹1,000
      const cards = app.get(ScratchCardsService);
      const ready = [];
      for (let i = 0; i < 8; i++) ready.push(await giveCard());
      const waiting = [];
      for (let i = 0; i < 8; i++) waiting.push(await payingUser());
      const ds = dataSourceOf(app);
      await Promise.all([
        ...ready.map(({ userId, card }) => cards.scratch(userId, card!.id)),
        ...waiting.map(({ orderId }) => cards.giveFor(RewardTrigger.FIRST_RECHARGE, orderId)),
        ...Array.from({ length: 4 }, () =>
          ds.transaction((m) =>
            account.withdraw(m, { moneyActionId: randomUUID(), amountPaise: 1_000, bankReference: null, note: 'x' }),
          ),
        ),
      ]);
      expect(await balances()).toEqual({ balance: 120_000 - 8 * 700 - 4_000, reserved: 8 * 700 });
    });
  });

  describe('Adding and taking out money', () => {
    let owner: CmsSession;
    let adminA: CmsSession;
    let adminB: CmsSession;
    let editor: CmsSession;

    beforeEach(async () => {
      owner = await cmsLogin(app, (await createCmsUser(app, CMSRole.SUPER_ADMIN)).email);
      adminA = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
      adminB = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
      editor = await cmsLogin(app, (await createCmsUser(app, CMSRole.EDITOR)).email);
    });

    const get = (url: string, s: CmsSession) => app.inject({ method: 'GET', url, headers: cmsAuth(s) });
    const post = (url: string, s: CmsSession, payload: object = {}) =>
      app.inject({ method: 'POST', url, headers: cmsAuth(s), payload });
    const ask = (s: CmsSession, kind: 'fund' | 'withdraw', amountPaise: number, extra: object = {}) =>
      post('/cms/money-actions', s, {
        kind: `reward_account_${kind}`,
        amountPaise,
        bankReference: kind === 'fund' ? 'utr 123' : undefined,
        reason: 'Marketing budget for January',
        requestKey: randomUUID(),
        ...extra,
      });
    const approve = (s: CmsSession, id: string) => post(`/cms/money-actions/${id}/approve`, s);

    it('one admin asks, another approves, and the money is added once', async () => {
      const requestKey = randomUUID();
      const asked = await ask(adminA, 'fund', 100_000, { requestKey });
      expect(asked.statusCode).toBe(200);
      const { id } = asked.json();
      expect((await ask(adminA, 'fund', 100_000, { requestKey, bankReference: 'UTR123' })).json().id).toBe(id);
      expect((await ask(adminA, 'fund', 200_000, { requestKey })).statusCode).toBe(409);
      expect((await balances()).balance).toBe(0);

      expect((await approve(adminA, id)).statusCode).toBe(403);
      expect((await approve(editor, id)).statusCode).toBe(403);
      const replies = await Promise.all([approve(adminB, id), approve(owner, id), approve(adminB, id)]);
      expect(replies.filter((r) => r.json().status === 'executed')).toHaveLength(1);
      expect(await balances()).toEqual({ balance: 100_000, reserved: 0 });

      const page = (await get('/cms/reward-account/entries?page=1', editor)).json();
      expect(page).toMatchObject({
        total: 1,
        items: [{ kind: 'funding', amountPaise: 100_000, balanceAfterPaise: 100_000, bankReference: 'UTR123' }],
      });
      expect((await get('/cms/reward-account', editor)).json()).toMatchObject({
        balancePaise: 100_000,
        freePaise: 100_000,
        addedPaise: 100_000,
        isLow: false,
      });
      const alerts = await sql(`SELECT summary FROM cms_owner_alerts ORDER BY "createdAt"`);
      expect(alerts.map((a: { summary: string }) => a.summary)).toEqual([
        expect.stringContaining('add ₹1,000.00 to the rewards account'),
        expect.stringContaining('add ₹1,000.00 to the rewards account'),
      ]);
    });

    it('refuses the same bank transfer twice, also at the same moment', async () => {
      const first = (await ask(adminA, 'fund', 5_000)).json();
      // Only one request may wait at a time.
      expect((await ask(adminB, 'fund', 5_000)).statusCode).toBe(409);
      await approve(adminB, first.id);
      expect((await ask(adminA, 'fund', 5_000, { bankReference: ' UTR 123 ' })).json().message).toMatch(
        /already added/,
      );
      await expect(addMoney(5_000, 'UTR123')).rejects.toBeInstanceOf(RewardAccountRefused);
      const attempts = await Promise.allSettled([addMoney(1, 'SAME'), addMoney(1, 'SAME')]);
      expect(attempts.map((a) => a.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect((await balances()).balance).toBe(5_001);
    });

    it('needs an amount and, to add money, a bank reference; editors cannot ask', async () => {
      expect((await ask(adminA, 'fund', 0)).statusCode).toBe(422);
      expect((await ask(adminA, 'fund', 1.5)).statusCode).toBe(422);
      expect((await ask(adminA, 'fund', 100, { bankReference: '  ' })).statusCode).toBe(409);
      expect((await ask(editor, 'fund', 100)).statusCode).toBe(403);
      expect(
        (
          await post('/cms/money-actions', adminA, {
            kind: 'recharge_force_failed',
            reason: 'no recharge id given',
            requestKey: randomUUID(),
          })
        ).statusCode,
      ).toBe(422);
    });

    it('takes out only free money, and checks again at approval', async () => {
      await seedCards(1_000);
      await giveCard(); // ₹7 of the ₹10 is set aside
      expect((await ask(adminA, 'withdraw', 301)).json().message).toMatch(/Only ₹3\.00/);
      const { id } = (await ask(adminA, 'withdraw', 300)).json();
      await dataSourceOf(app).transaction((m) => account.reserve(m, 1)); // a reward came first
      const refused = (await approve(adminB, id)).json();
      expect(refused).toMatchObject({ status: 'failed', result: { error: expect.stringMatching(/Only ₹2\.99/) } });
      expect((await balances()).balance).toBe(1_000);
      await sql(`UPDATE reward_account SET "reservedPaise" = "reservedPaise" - 1`);

      const again = (await ask(adminA, 'withdraw', 300)).json();
      expect((await approve(adminB, again.id)).json().status).toBe('executed');
      expect(await balances()).toEqual({ balance: 700, reserved: 700 });
    });

    it('a card and a withdrawal at once: only one gets the last money', async () => {
      await seedCards(700);
      const { orderId } = await payingUser();
      const { id } = (await ask(adminA, 'withdraw', 700)).json();
      const [card, taken] = await Promise.all([
        app.get(ScratchCardsService).giveFor(RewardTrigger.FIRST_RECHARGE, orderId),
        approve(adminB, id),
      ]);
      expect([!!card, taken.json().status === 'executed'].filter(Boolean)).toHaveLength(1);
    });

    it('tells the owner once a day when it is low, and only while rewards are on', async () => {
      const scheduler = app.get(RewardsScheduler);
      const lowAlerts = async () =>
        (await sql(`SELECT count(*)::int AS n FROM cms_owner_alerts WHERE kind = 'reward_account.low'`))[0].n;
      await scheduler.warnIfLow();
      expect(await lowAlerts()).toBe(0); // nothing is switched on
      await seedCampaign(app, RewardTrigger.INVITE);
      await scheduler.warnIfLow();
      expect(await lowAlerts()).toBe(0); // ₹1,000 is enough

      const url = '/cms/reward-account';
      const payload = { lowBalancePaise: 100_001 };
      expect((await app.inject({ method: 'PATCH', url, headers: cmsAuth(adminA), payload })).statusCode).toBe(403);
      expect((await app.inject({ method: 'PATCH', url, headers: cmsAuth(owner), payload })).json().isLow).toBe(true);
      await Promise.all([scheduler.warnIfLow(), scheduler.warnIfLow()]);
      expect(await lowAlerts()).toBe(1);
    });

    it('the bank must cover users and the rewards account; paying a reward changes nothing there', async () => {
      await seedCards(10_000);
      const { userId, card } = await giveCard();
      const metrics = app.get(MetricsService);
      const total = async () => {
        const must = await metrics.bankMustHold(istToday());
        return must.balancePaise + must.rewardAccountPaise;
      };
      expect(await total()).toBe(10_000);
      await app.get(ScratchCardsService).scratch(userId, card!.id);
      expect(await total()).toBe(10_000);

      // The money came in days ago; ₹5 more arrived after midnight and isn't in yesterday's closing balance.
      await sql(`ALTER TABLE reward_account_entries DISABLE TRIGGER USER`);
      await sql(`UPDATE reward_account_entries SET "createdAt" = now() - interval '3 days' WHERE kind = 'funding'`);
      await sql(`ALTER TABLE reward_account_entries ENABLE TRIGGER USER`);
      await addMoney(500);

      const yesterday = addDays(istToday(), -1);
      await app.get(DailySnapshotService).capture(yesterday, 'test');
      // Whatever the time of day the test runs, count it as done just after midnight.
      await sql(
        `UPDATE daily_money_snapshots
            SET "owedCapturedAt" = ((date + 1)::timestamp - interval '5 hours 25 minutes') AT TIME ZONE 'UTC'`,
      );
      expect((await get(`/cms/bank-checks/day?date=${yesterday}`, adminA)).json()).toMatchObject({
        owed: { balancePaise: 700 },
        rewardAccountPaise: 9_300,
      });
      const record = (bankClosingPaise: number, explanation?: string) =>
        post('/cms/bank-checks', adminA, { date: yesterday, bankClosingPaise, explanation });
      expect((await record(9_999)).statusCode).toBe(422);
      expect((await record(10_000)).json()).toMatchObject({ status: 'ok', gapPaise: 0, rewardAccountPaise: 9_300 });
      const corrected = await app.inject({
        method: 'PATCH',
        url: `/cms/bank-checks/${yesterday}`,
        headers: cmsAuth(owner),
        payload: { bankClosingPaise: 9_000, reason: 'Wrong statement line', explanation: 'Transfer not booked yet' },
      });
      expect(corrected.json()).toMatchObject({ status: 'mismatch', gapPaise: -1_000 });
    });
  });

  it('Postgres itself refuses an overdraft, a second account and changing an entry', async () => {
    await addMoney(500);
    await expect(sql(`UPDATE reward_account SET "balancePaise" = -1`)).rejects.toThrow('CHK_reward_account_amounts');
    await expect(sql(`UPDATE reward_account SET "reservedPaise" = 501`)).rejects.toThrow('CHK_reward_account_amounts');
    await expect(sql(`INSERT INTO reward_account (id) VALUES (2)`)).rejects.toThrow('CHK_reward_account_single');
    await expect(sql(`UPDATE reward_account_entries SET "amountPaise" = 1`)).rejects.toThrow('insert-only');
    await expect(sql(`DELETE FROM reward_account_entries`)).rejects.toThrow('insert-only');
  });

  it('the migration copies past rewards in, and can be undone only until staff move money', async () => {
    await seedCards(50_000);
    const opened = await giveCard();
    await giveCard();
    await app.get(ScratchCardsService).scratch(opened.userId, opened.card!.id);
    const { user } = await createUserWithWallet(app);
    const inviteId = randomUUID();
    await dataSourceOf(app).transaction((m) =>
      account.pay(m, {
        kind: 'invite',
        sourceId: inviteId,
        userId: user.id,
        amountPaise: 500,
        trigger: RewardTrigger.INVITE,
        isReserved: false,
      }),
    );

    const migration = new RewardAccount1799100000000();
    const later = new RewardRules1799200000000(); // it changes the same tables
    const runner = dataSourceOf(app).createQueryRunner();
    try {
      await expect(migration.down(runner)).rejects.toThrow("Can't undo");
      await sql(`ALTER TABLE reward_account_entries DISABLE TRIGGER USER`);
      await sql(`DELETE FROM reward_account_entries WHERE kind = 'funding'`);
      await runner.startTransaction();
      await later.down(runner);
      await migration.down(runner);
      await migration.up(runner);
      await later.up(runner);
      await runner.commitTransaction();
    } finally {
      await runner.release();
    }
    expect(await balances()).toEqual({ balance: 700, reserved: 700 });
    expect(
      await sql(
        `SELECT kind, "amountPaise"::int AS amount, "balanceAfterPaise"::int AS after, "sourceId"
           FROM reward_account_entries ORDER BY id`,
      ),
    ).toEqual([
      { kind: 'opening', amount: 1_900, after: 1_900, sourceId: 'opening' },
      { kind: 'scratch_card', amount: -700, after: 1_200, sourceId: opened.card!.id },
      { kind: 'invite', amount: -500, after: 700, sourceId: inviteId },
    ]);
  });
});
