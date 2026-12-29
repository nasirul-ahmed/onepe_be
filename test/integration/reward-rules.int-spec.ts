import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardCouponCode } from '@modules/database/entities/reward-coupon-code.entity';
import { RewardPrize } from '@modules/database/entities/reward-prize.entity';
import { ScratchCard } from '@modules/database/entities/scratch-card.entity';
import { ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { User } from '@modules/database/entities/user.entity';
import { RewardRules1799200000000 } from '@modules/database/migrations/1799200000000-RewardRules';
import { RewardAccountService } from '@modules/reward-account/reward-account.service';
import { InvitesService } from '@modules/rewards/invites.service';
import { ScratchCardsService } from '@modules/rewards/scratch-cards.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CMSRole } from '@shared/enums/cms-enums';
import { UserStatus } from '@shared/enums/user-enums';
import { financialYearStart } from '@shared/helpers/india-time';
import { createTestApp } from './support/app';
import { authHeader, LoggedInUser, loginAs } from './support/auth';
import { seedCampaign, seedPrize } from './support/catalogue';
import { cmsAuth, cmsLogin, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, readWallet, truncateAllTables } from './support/db';
import { addOrder, claimInvite, expectBooksToMatch, inviteCodeOf, payAsFriend, referralOf } from './support/rewards';

const DAY = 86_400_000;

/** RW2: who earns a reward, until when, and how much (docs/plan-company-rewards-account.md). */
describe('Reward rules', () => {
  let app: NestFastifyApplication;
  let invites: InvitesService;
  let cards: ScratchCardsService;

  beforeAll(async () => {
    app = await createTestApp();
    invites = app.get(InvitesService);
    cards = app.get(ScratchCardsService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });
  afterEach(() => expectBooksToMatch(app));

  const sql = (query: string, params: unknown[] = []) => dataSourceOf(app).query(query, params);
  const balanceOf = async (user: LoggedInUser) => (await readWallet(app, user.userId)).balance;
  const spent = async (trigger: RewardTrigger) =>
    (await dataSourceOf(app).getRepository(RewardCampaign).findOneByOrFail({ trigger })).spentPaise;
  const reserved = async () => Number((await sql(`SELECT "reservedPaise" AS paise FROM reward_account`))[0].paise);
  const setYearlyLimit = (paise: number) => sql(`UPDATE reward_account SET "yearlyLimitPaise" = $1`, [paise]);

  /** An inviter and a friend who used their code. */
  async function invitedFriend(phones: { inviter?: string; friend?: string } = {}) {
    const inviter = await loginAs(app, undefined, phones.inviter);
    const friend = await loginAs(app, undefined, phones.friend);
    expect((await claimInvite(app, friend, await inviteCodeOf(app, inviter))).statusCode).toBe(200);
    return { inviter, friend };
  }
  async function cardFor(user: LoggedInUser, trigger: RewardTrigger.FIRST_RECHARGE = RewardTrigger.FIRST_RECHARGE) {
    return cards.giveFor(trigger, await addOrder(app, user.userId));
  }
  const superAdmin = async () => cmsAuth(await cmsLogin(app, (await createCmsUser(app, CMSRole.SUPER_ADMIN)).email));

  describe('Invites', () => {
    beforeEach(() => seedCampaign(app, RewardTrigger.INVITE));

    it.each([
      ['₹99', { amount: 99 }],
      ['a failed payment', { status: ServiceOrderStatus.FAILED }],
      ['a pending payment', { status: ServiceOrderStatus.PENDING }],
      ['a credit card bill', { serviceType: ServiceType.CREDIT_CARD_BILL, amount: 5_000 }],
    ])('%s earns nothing, and a good payment afterwards does', async (_, order) => {
      const { inviter, friend } = await invitedFriend();
      await payAsFriend(app, friend.userId, order);
      expect(await invites.sweep()).toBe(0);
      expect((await referralOf(app, friend)).status).toBe('waiting');
      await payAsFriend(app, friend.userId, { amount: 100 });
      expect(await balanceOf(inviter)).toBe(500);
    });

    /** Moves the moment the friend joined into the past. */
    const joinedDaysAgo = (friend: LoggedInUser, days: number) =>
      sql(
        `UPDATE referrals SET "createdAt" = now() - make_interval(secs => $2),
                "expiresAt" = now() - make_interval(secs => $2) + interval '28 days' WHERE "inviteeId" = $1`,
        [friend.userId, days * 86_400],
      );

    it('a payment made on day 28 counts, also when it is confirmed later', async () => {
      const { inviter, friend } = await invitedFriend();
      await joinedDaysAgo(friend, 29);
      const madeOnDay28 = { createdAt: new Date(Date.now() - 1.1 * DAY), status: ServiceOrderStatus.PENDING };
      const orderId = await addOrder(app, friend.userId, madeOnDay28);
      expect(await invites.expireOld()).toBe(0); // still open, so the invite waits
      await sql(`UPDATE service_orders SET status = 'SUCCESS' WHERE id = $1`, [orderId]);
      expect(await invites.expireOld()).toBe(0);
      expect(await invites.sweep()).toBe(1);
      expect(await balanceOf(inviter)).toBe(500);
    });

    it('a payment made on day 29 is too late, and the invite expires', async () => {
      const { inviter, friend } = await invitedFriend();
      await joinedDaysAgo(friend, 29);
      await payAsFriend(app, friend.userId);
      expect(await invites.expireOld()).toBe(1);
      expect((await referralOf(app, friend)).status).toBe('expired');
      expect(await invites.sweep()).toBe(0);
      expect(await balanceOf(inviter)).toBe(0);
    });

    it('pays what was promised when the friend joined, whatever changes later', async () => {
      const { inviter, friend } = await invitedFriend();
      await dataSourceOf(app)
        .getRepository(RewardCampaign)
        .update({ trigger: RewardTrigger.INVITE }, { amountPaise: 100, minAmountPaise: 50_000 });
      await payAsFriend(app, friend.userId, { amount: 100 });
      expect(await balanceOf(inviter)).toBe(500);
    });

    it('an earned invite waits while invites are switched off; one used then never pays', async () => {
      const { inviter, friend } = await invitedFriend();
      const campaigns = dataSourceOf(app).getRepository(RewardCampaign);
      await campaigns.update({ trigger: RewardTrigger.INVITE }, { isActive: false });
      await payAsFriend(app, friend.userId);
      expect((await referralOf(app, friend)).status).toBe('earned');
      const late = await loginAs(app);
      await claimInvite(app, late, await inviteCodeOf(app, inviter));

      await campaigns.update({ trigger: RewardTrigger.INVITE }, { isActive: true });
      await payAsFriend(app, late.userId);
      await invites.sweep();
      expect(await balanceOf(inviter)).toBe(500);
      expect(await referralOf(app, late)).toMatchObject({ status: 'not_paid', closedReason: 'rewards_off' });
    });

    it('a large promise there is no money for doesn’t hold up smaller ones', async () => {
      const [big, small, smallest] = [await invitedFriend(), await invitedFriend(), await invitedFriend()];
      await sql(`UPDATE referrals SET "offeredPaise" = 5000 WHERE "inviteeId" = $1`, [big.friend.userId]);
      await dataSourceOf(app)
        .getRepository(RewardCampaign)
        .update({ trigger: RewardTrigger.INVITE }, { budgetPaise: 1_200 });
      for (const { friend } of [big, small, smallest]) await payAsFriend(app, friend.userId);
      expect((await referralOf(app, big.friend)).status).toBe('earned');
      expect([await balanceOf(small.inviter), await balanceOf(smallest.inviter)]).toEqual([500, 500]);
    });

    it('expiring and paying at the same moment: a payment made in time always wins', async () => {
      for (let i = 0; i < 4; i++) {
        const { inviter, friend } = await invitedFriend();
        await joinedDaysAgo(friend, 29);
        const orderId = await addOrder(app, friend.userId, { createdAt: new Date(Date.now() - 1.1 * DAY) });
        await Promise.all([invites.expireOld(), invites.onPayment(orderId), invites.expireOld()]);
        expect((await referralOf(app, friend)).status).toBe('paid');
        expect(await balanceOf(inviter)).toBe(500);
      }
    });

    it('a code can’t be entered while the first payment is still open', async () => {
      const [inviter, friend] = [await loginAs(app), await loginAs(app)];
      await addOrder(app, friend.userId, { status: ServiceOrderStatus.PENDING });
      const reply = await claimInvite(app, friend, await inviteCodeOf(app, inviter));
      expect(reply.json().code).toBe(ErrorCodes.INVITE_NOT_ALLOWED);
    });

    it('a blocked inviter gets nothing', async () => {
      const { inviter, friend } = await invitedFriend();
      await dataSourceOf(app).getRepository(User).update(inviter.userId, { status: UserStatus.SUSPENDED });
      await payAsFriend(app, friend.userId);
      expect(await referralOf(app, friend)).toMatchObject({ status: 'not_paid', closedReason: 'account_blocked' });
    });

    it('a phone earns one invite, and never one for the inviter who used it', async () => {
      const first = await invitedFriend({ friend: 'phone-1' });
      await payAsFriend(app, first.friend.userId);
      expect(await balanceOf(first.inviter)).toBe(500);

      for (const phones of [{ friend: 'phone-1' }, { inviter: 'phone-2', friend: 'phone-2' }]) {
        const { inviter, friend } = await invitedFriend(phones);
        await payAsFriend(app, friend.userId);
        expect(await referralOf(app, friend)).toMatchObject({ status: 'not_paid', closedReason: 'phone_used' });
        expect(await balanceOf(inviter)).toBe(0);
      }
      const website = await invitedFriend(); // no phone to check
      await payAsFriend(app, website.friend.userId);
      expect(await balanceOf(website.inviter)).toBe(500);
    });

    it('two friends on one phone paying at the same moment: one invite is paid', async () => {
      const [a, b] = [await invitedFriend({ friend: 'shared' }), await invitedFriend({ friend: 'shared' })];
      await Promise.all([payAsFriend(app, a.friend.userId), payAsFriend(app, b.friend.userId)]);
      expect((await balanceOf(a.inviter)) + (await balanceOf(b.inviter))).toBe(500);
    });
  });

  describe('Yearly limit', () => {
    it('an invite and a card at the same moment can’t pass it', async () => {
      await seedCampaign(app, RewardTrigger.INVITE);
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE, { amountPaise: 500 });
      await setYearlyLimit(900);
      for (let i = 0; i < 4; i++) {
        const { inviter, friend } = await invitedFriend();
        const [friendsOrder, ownOrder] = [await addOrder(app, friend.userId), await addOrder(app, inviter.userId)];
        const [card] = await Promise.all([
          cards.giveFor(RewardTrigger.FIRST_RECHARGE, ownOrder),
          invites.onPayment(friendsOrder),
        ]);
        const { status, closedReason } = await referralOf(app, friend);
        expect([!!card, status === 'paid'].filter(Boolean)).toHaveLength(1);
        if (card) expect(closedReason).toBe('yearly_limit');
      }
    });

    it('starts again on 1 April, India time', async () => {
      const yearOf = async (moment: string) =>
        (await sql(`SELECT ${financialYearStart(`'${moment}'::timestamptz`)} AS start`))[0].start.toISOString();
      expect(await yearOf('2027-03-31T18:29:59Z')).toBe('2026-03-31T18:30:00.000Z'); // 23:59:59 on 31 March in India
      expect(await yearOf('2027-03-31T18:30:00Z')).toBe('2027-03-31T18:30:00.000Z');
      expect(await yearOf('2027-01-01T00:00:00Z')).toBe('2026-03-31T18:30:00.000Z');

      await seedCampaign(app, RewardTrigger.INVITE);
      await setYearlyLimit(500);
      const { inviter, friend } = await invitedFriend();
      await payAsFriend(app, friend.userId);
      const next = await loginAs(app);
      await claimInvite(app, next, await inviteCodeOf(app, inviter));
      await sql(`ALTER TABLE reward_account_entries DISABLE TRIGGER USER`);
      await sql(`UPDATE reward_account_entries SET "createdAt" = ${financialYearStart()} - interval '1 second'`);
      await sql(`ALTER TABLE reward_account_entries ENABLE TRIGGER USER`);
      await payAsFriend(app, next.userId);
      expect(await balanceOf(inviter)).toBe(1_000);
    });

    it('a card that was given can be opened even if the limit is lowered', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const user = await loginAs(app);
      const card = await cardFor(user);
      await setYearlyLimit(0);
      await cards.scratch(user.userId, card!.id);
      expect(await balanceOf(user)).toBe(700);
    });
  });

  describe('Cards', () => {
    beforeEach(() => seedCampaign(app, RewardTrigger.FIRST_RECHARGE));
    const makeOld = (cardId: string) =>
      sql(`UPDATE scratch_cards SET "expiresAt" = now() - interval '1 second' WHERE id = $1`, [cardId]);

    it('an expired card can’t be scratched, and its money goes back once', async () => {
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const user = await loginAs(app);
      const card = await cardFor(user);
      await makeOld(card!.id);

      const headers = authHeader(user.accessToken);
      const reply = await app.inject({ method: 'POST', url: `/rewards/${card!.id}/scratch`, headers });
      expect(reply.statusCode).toBe(409);
      expect(reply.json().code).toBe(ErrorCodes.REWARD_EXPIRED);
      expect(await reserved()).toBe(700); // not closed yet

      const closed = await Promise.all([cards.expireOld(), cards.expireOld(), cards.expireOld()]);
      expect(closed.reduce((a, b) => a + b)).toBe(1);
      expect([await reserved(), await spent(RewardTrigger.FIRST_RECHARGE)]).toEqual([0, 0]);
      const list = (await app.inject({ method: 'GET', url: '/rewards', headers })).json();
      expect(list).toMatchObject({
        items: [{ status: 'expired', amountPaise: 700 }],
        toScratch: 0,
        wonPaise: 0,
        rules: { cardDays: 45, yearlyLimitPaise: 200_000 },
      });
      expect(await cards.sweep()).toBe(0); // no second chance
    });

    it('scratching and closing at the same moment: paid or returned, never both', async () => {
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      for (let i = 0; i < 6; i++) {
        const user = await loginAs(app);
        const card = await cardFor(user);
        const close = dataSourceOf(app).transaction(async (m) => {
          await m.query(`SELECT 1 FROM reward_campaigns WHERE trigger = 'FIRST_RECHARGE' FOR UPDATE`);
          return cards.close(m, RewardTrigger.FIRST_RECHARGE, [card!.id], 'expired');
        });
        const [scratched, closed] = await Promise.allSettled([cards.scratch(user.userId, card!.id), close]);
        const isPaid = scratched.status === 'fulfilled';
        expect(closed).toMatchObject({ status: 'fulfilled', value: isPaid ? 0 : 1 });
        expect(await balanceOf(user)).toBe(isPaid ? 700 : 0);
        expect(await reserved()).toBe(0);
      }
    });

    it('a card never outlives its coupon', async () => {
      const validUntil = new Date(Date.now() + 5 * DAY);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE, {
        kind: 'brand',
        amountPaise: 0,
        title: '₹100 off',
        brandName: 'Test Brand',
        validUntil,
      });
      expect((await cardFor(await loginAs(app)))!.expiresAt).toEqual(validUntil);
    });

    it('people who can’t get a card don’t keep the others from theirs', async () => {
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const blocked = await loginAs(app);
      await sql(
        `INSERT INTO users (id, phone) SELECT uuid_generate_v4(), '+9170' || lpad(n::text, 8, '0') FROM generate_series(1, 120) n`,
      );
      await sql(
        `INSERT INTO service_orders (id, "userId", "transactionId", "serviceType", status, "targetIdentifier", amount, "createdAt", "completedAt")
         SELECT 'SO_' || id, id, 'SO_' || id, 'DTH', 'SUCCESS', '1', 200, now() - interval '1 hour', now()
           FROM users WHERE id <> $1`,
        [blocked.userId],
      );
      const last = await addOrder(app, blocked.userId);
      const give = cards.giveFor.bind(cards);
      jest.spyOn(cards, 'giveFor').mockImplementation(async (trigger, id) => (id === last ? give(trigger, id) : null));
      expect(await cards.sweep()).toBe(1);
      jest.restoreAllMocks();
    });

    it('cards closed, opened and given, invites paid and money taken out, all at once: no deadlock', async () => {
      await seedCampaign(app, RewardTrigger.INVITE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const account = app.get(RewardAccountService);
      const open: { user: LoggedInUser; cardId: string }[] = [];
      const pairs: Awaited<ReturnType<typeof invitedFriend>>[] = [];
      for (let i = 0; i < 5; i++) {
        const user = await loginAs(app);
        open.push({ user, cardId: (await cardFor(user))!.id });
        pairs.push(await invitedFriend());
      }
      await makeOld(open[0].cardId);
      await makeOld(open[1].cardId);
      await Promise.all([
        cards.expireOld(),
        cards.expireOld(),
        ...open.slice(2).map(({ user, cardId }) => cards.scratch(user.userId, cardId)),
        // Each inviter earns an invite and a card at the same moment.
        ...pairs.map(({ friend }) => payAsFriend(app, friend.userId)),
        ...pairs.map(({ inviter }) => cardFor(inviter)),
        ...[1, 2, 3].map((n) =>
          dataSourceOf(app).transaction((m) =>
            account.withdraw(m, { moneyActionId: `w${n}`, amountPaise: 100, bankReference: null, note: 'x' }),
          ),
        ),
      ]);
      await invites.sweep();
      for (const { inviter } of pairs) expect(await balanceOf(inviter)).toBe(500);
      expect(await reserved()).toBe(5 * 700);
    });

    it('an unseen coupon code can be won by someone else', async () => {
      const { id: prizeId } = await seedPrize(app, RewardTrigger.FIRST_RECHARGE, {
        kind: 'brand',
        amountPaise: 0,
        title: '₹100 off',
        brandName: 'Test Brand',
        usesUniqueCodes: true,
        maxCards: 1,
      });
      await dataSourceOf(app).getRepository(RewardCouponCode).insert({ prizeId, code: 'ONLY-ONE' });
      const [first, second] = [await loginAs(app), await loginAs(app)];
      const card = await cardFor(first);
      expect(await cardFor(second)).toBeNull();
      await makeOld(card!.id);
      await cards.expireOld();
      expect(await cards.sweep()).toBe(1);
      const [{ id }] = (await cards.list(second.userId)).items;
      expect(await cards.scratch(second.userId, id)).toMatchObject({ couponCode: 'ONLY-ONE' });
      const old = await dataSourceOf(app).getRepository(ScratchCard).findOneByOrFail({ id: card!.id });
      expect(old).toMatchObject({ closedReason: 'expired', couponCode: null });
    });

    it('a second account on one phone gets no card; its owner’s other reward types still count', async () => {
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const [first, second, website] = [
        await loginAs(app, undefined, 'phone-1'),
        await loginAs(app, undefined, 'phone-1'),
        await loginAs(app),
      ];
      expect(await cardFor(first)).not.toBeNull();
      expect(await cardFor(second)).toBeNull();
      expect(await cards.sweep()).toBe(0);
      expect(await cardFor(website)).not.toBeNull();
      expect(await sql(`SELECT "deviceId", trigger, "userId" FROM reward_devices`)).toEqual([
        { deviceId: 'phone-1', trigger: 'FIRST_RECHARGE', userId: first.userId },
      ]);
    });

    it('an app that sends no phone id is not mistaken for a browser’s id', async () => {
      const user = await loginAs(app);
      await sql(`UPDATE user_sessions SET platform = 'android', "deviceId" = NULL WHERE "userId" = $1`, [user.userId]);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      expect(await cardFor(user)).not.toBeNull();
      expect(await sql(`SELECT * FROM reward_devices`)).toEqual([]);
    });

    it('switching a prize on switches the other one off; Postgres refuses two', async () => {
      const five = await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const headers = await superAdmin();
      const made = await app.inject({
        method: 'POST',
        url: '/cms/rewards/campaigns/FIRST_RECHARGE/prizes',
        headers,
        payload: { kind: 'cash', title: '₹10 cashback', amountPaise: 1_000 },
      });
      expect(made.statusCode).toBe(201);
      const activeIds = async () =>
        (await dataSourceOf(app).getRepository(RewardPrize).findBy({ isActive: true })).map((p) => p.id);
      expect(await activeIds()).toEqual([made.json().id]);
      const url = `/cms/rewards/prizes/${five.id}`;
      await app.inject({ method: 'PATCH', url, headers, payload: { isActive: true } });
      expect(await activeIds()).toEqual([five.id]);
      await expect(sql(`UPDATE reward_prizes SET "isActive" = true`)).rejects.toThrow('UQ_reward_prizes_one_active');
    });
  });

  describe('Refusing', () => {
    const refuse = (headers: Record<string, string>, what: 'invites' | 'cards', id: string) =>
      app.inject({
        method: 'POST',
        url: `/cms/rewards/${what}/${id}/refuse`,
        headers,
        payload: { reason: 'Fake accounts' },
      });

    it('staff stop an unpaid invite or an unopened card; the owner is told', async () => {
      await seedCampaign(app, RewardTrigger.INVITE);
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const { inviter, friend } = await invitedFriend();
      const card = await cardFor(inviter);
      const invite = await referralOf(app, friend);
      const editor = cmsAuth(await cmsLogin(app, (await createCmsUser(app, CMSRole.EDITOR)).email));
      const admin = cmsAuth(await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email));

      expect((await refuse(editor, 'invites', invite.id)).statusCode).toBe(403);
      expect((await refuse(admin, 'invites', invite.id)).statusCode).toBe(200);
      expect((await refuse(admin, 'cards', card!.id)).statusCode).toBe(200);
      expect((await refuse(admin, 'cards', card!.id)).statusCode).toBe(409);
      await payAsFriend(app, friend.userId);
      await expect(cards.scratch(inviter.userId, card!.id)).rejects.toThrow();
      expect(await balanceOf(inviter)).toBe(0);
      expect(await reserved()).toBe(0);
      expect(await sql(`SELECT count(*)::int AS n FROM cms_owner_alerts WHERE kind = 'reward.refused'`)).toEqual([
        { n: 2 },
      ]);
      expect(await sql(`SELECT count(*)::int AS n FROM cms_audit_log WHERE action = 'reward.refuse'`)).toEqual([
        { n: 2 },
      ]);
    });

    it('refusing at the moment of payment: paid or refused, never both', async () => {
      await seedCampaign(app, RewardTrigger.INVITE);
      const admin = await superAdmin();
      for (let i = 0; i < 4; i++) {
        const { inviter, friend } = await invitedFriend();
        const invite = await referralOf(app, friend);
        const [, reply] = await Promise.all([payAsFriend(app, friend.userId), refuse(admin, 'invites', invite.id)]);
        const { status } = await referralOf(app, friend);
        expect(status).toBe(reply.statusCode === 200 ? 'refused' : 'paid');
        expect(await balanceOf(inviter)).toBe(status === 'paid' ? 500 : 0);
      }
    });
  });

  it('the migration keeps one ₹5 prize, gives old cards 45 days, and can’t be undone once the new rules were used', async () => {
    await seedCampaign(app, RewardTrigger.INVITE);
    await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
    await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
    const user = await loginAs(app, undefined, 'phone-1');
    await cardFor(user);
    const { friend } = await invitedFriend();
    const paidFriend = await loginAs(app, undefined, 'phone-2');
    const migration = new RewardRules1799200000000();
    const runner = dataSourceOf(app).createQueryRunner();
    try {
      await expect(migration.down(runner)).rejects.toThrow("Can't undo");
      await sql(`DELETE FROM referrals WHERE "inviteeId" = $1`, [friend.userId]);
      await runner.startTransaction();
      await migration.down(runner);
      await runner.query(`UPDATE reward_prizes SET title = '₹7'`);
      await runner.query(
        `INSERT INTO reward_prizes (trigger, kind, "amountPaise", title, "isActive")
         VALUES ('FIRST_RECHARGE', 'cash', 500, '₹5', true), ('FIRST_RECHARGE', 'cash', 1000, '₹10', true)`,
      );
      await runner.query(`INSERT INTO referrals ("inviterId", "inviteeId", code) VALUES ($1, $2, 'OLD')`, [
        user.userId,
        friend.userId,
      ]);
      await runner.query(
        `INSERT INTO referrals ("inviterId", "inviteeId", code, "rewardPaise") VALUES ($1, $2, 'OLD', 500)`,
        [user.userId, paidFriend.userId],
      );
      await migration.up(runner);
      await runner.commitTransaction();
    } finally {
      await runner.release();
    }
    expect(await sql(`SELECT title FROM reward_prizes WHERE "isActive"`)).toEqual([{ title: '₹5' }]);
    expect(await sql(`SELECT "deviceId", trigger FROM reward_devices ORDER BY 1`)).toEqual([
      { deviceId: 'phone-1', trigger: 'FIRST_RECHARGE' },
      { deviceId: 'phone-2', trigger: 'INVITE' },
    ]);
    expect(await referralOf(app, friend)).toMatchObject({ status: 'not_paid', closedReason: 'earlier_rules' });
    expect(await referralOf(app, paidFriend)).toMatchObject({
      status: 'paid',
      rewardPaise: 500,
      earnedAt: expect.any(Date),
    });
    const [card] = await dataSourceOf(app).getRepository(ScratchCard).find();
    expect((card.expiresAt.getTime() - Date.now()) / DAY).toBeCloseTo(45, 1);
  });
});
