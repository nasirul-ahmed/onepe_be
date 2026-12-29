import { Referral } from '@modules/database/entities/referral.entity';
import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardCouponCode } from '@modules/database/entities/reward-coupon-code.entity';
import { RewardPrize } from '@modules/database/entities/reward-prize.entity';
import { ScratchCard } from '@modules/database/entities/scratch-card.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { User } from '@modules/database/entities/user.entity';
import { InvitesService } from '@modules/rewards/invites.service';
import { RewardsScheduler } from '@modules/rewards/rewards.scheduler';
import { ScratchCardsService } from '@modules/rewards/scratch-cards.service';
import { WalletService } from '@modules/wallet/wallet.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CMSRole } from '@shared/enums/cms-enums';
import { UserStatus } from '@shared/enums/user-enums';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { authHeader, LoggedInUser, loginAs } from './support/auth';
import { seedCampaign, seedPrize } from './support/catalogue';
import { cmsAuth, cmsLogin, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, ledgerFor, readWallet, transactionsFor, truncateAllTables } from './support/db';
import { initiateRecharge, seedBalance, seededPlan, waitForOrder } from './support/recharge';
import { payAsFriend, referralOf } from './support/rewards';

describe('Invites and scratch cards', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });
  afterEach(() => jest.restoreAllMocks());

  const get = (url: string, user: LoggedInUser) =>
    app.inject({ method: 'GET', url, headers: authHeader(user.accessToken) });
  const codeOf = async (user: LoggedInUser): Promise<string> => (await get('/invites/me', user)).json().code;
  const claim = (user: LoggedInUser, code: string) =>
    app.inject({ method: 'POST', url: '/invites/claim', headers: authHeader(user.accessToken), payload: { code } });
  const balanceOf = async (user: LoggedInUser) => (await readWallet(app, user.userId)).balance;
  const campaign = (trigger: RewardTrigger) =>
    dataSourceOf(app).getRepository(RewardCampaign).findOneByOrFail({ trigger });

  async function recharge(user: LoggedInUser, mobileNumber = '9876543211') {
    const plan = await seededPlan(app, 239);
    const { orderId } = (await initiateRecharge(app, user.accessToken, { mobileNumber, plan })).json();
    return waitForOrder(app, orderId, (o) =>
      [ServiceOrderStatus.SUCCESS, ServiceOrderStatus.FAILED].includes(o.status),
    );
  }

  describe('Invites', () => {
    beforeEach(() => seedCampaign(app, RewardTrigger.INVITE));

    it('pays the inviter ₹5 after the friend’s first recharge, not before, and shows it', async () => {
      const [inviter, friend] = [await loginAs(app), await loginAs(app)];
      const code = await codeOf(inviter);
      expect(await codeOf(inviter)).toBe(code);

      expect((await claim(friend, ` ${code.toLowerCase()} `)).statusCode).toBe(200);
      expect(await balanceOf(inviter)).toBe(0);
      expect((await get('/invites/me', inviter)).json()).toMatchObject({
        friendsJoined: 1,
        earnedPaise: 0,
        minPaymentPaise: 10_000,
        payWindowDays: 28,
        friends: [{ status: 'waiting', rewardPaise: 500 }],
      });

      await seedBalance(app, friend.userId, 1_000_000);
      await recharge(friend);
      for (let i = 0; i < 50 && !(await balanceOf(inviter)); i++) await new Promise((done) => setTimeout(done, 50));
      expect(await balanceOf(inviter)).toBe(500);
      const mine = (await get('/invites/me', inviter)).json();
      expect(mine).toMatchObject({ friendsJoined: 1, earnedPaise: 500, rewardPaise: 500 });
      expect(mine.link).toContain(`/invite?code=${code}`);
      expect(mine.friends[0]).toMatchObject({ status: 'paid', rewardPaise: 500 });
      expect(mine.friends[0].name).toBe(`••••••${friend.phone.slice(-4)}`);
      expect(JSON.stringify(mine)).not.toContain(friend.phone);

      const wallet = await readWallet(app, inviter.userId);
      const [entry] = await ledgerFor(app, wallet.id);
      expect(entry).toMatchObject({ amount: 500, balanceAfter: 500 });
      expect((await transactionsFor(app, inviter.userId))[0]).toMatchObject({ provider: 'REWARD', amount: 500 });
    });

    it('the same claim and the same payment eight times at once pay once', async () => {
      const [inviter, friend] = [await loginAs(app), await loginAs(app)];
      const code = await codeOf(inviter);
      const replies = await Promise.all(Array.from({ length: 8 }, () => claim(friend, code)));
      expect(replies.map((r) => r.statusCode)).toEqual(Array(8).fill(200));
      const invites = app.get(InvitesService);
      await Promise.all([
        ...Array.from({ length: 4 }, () => payAsFriend(app, friend.userId)),
        ...Array.from({ length: 4 }, () => invites.sweep()),
      ]);
      await invites.sweep();
      expect(await balanceOf(inviter)).toBe(500);
      expect((await campaign(RewardTrigger.INVITE)).spentPaise).toBe(500);
    });

    it('two inviters at once: exactly one gets the friend and the money', async () => {
      const [a, b, friend] = [await loginAs(app), await loginAs(app), await loginAs(app)];
      const codes = [await codeOf(a), await codeOf(b)];
      const replies = await Promise.all(codes.map((code) => claim(friend, code)));
      expect(replies.map((r) => r.statusCode).sort()).toEqual([200, 422]);
      await payAsFriend(app, friend.userId);
      expect((await balanceOf(a)) + (await balanceOf(b))).toBe(500);
    });

    it('refuses your own code, an unknown one, a blocked inviter and inviting back', async () => {
      const [inviter, friend, blocked] = [await loginAs(app), await loginAs(app), await loginAs(app)];
      const code = await codeOf(inviter);
      const blockedCode = await codeOf(blocked);
      await dataSourceOf(app).getRepository(User).update(blocked.userId, { status: UserStatus.SUSPENDED });

      for (const [who, what] of [
        [inviter, code],
        [friend, 'NOSUCH2'],
        [friend, blockedCode],
      ] as const) {
        const reply = await claim(who, what);
        expect(reply.statusCode).toBe(422);
        expect(reply.json().code).toBe(ErrorCodes.INVITE_CODE_INVALID);
      }
      await claim(friend, code);
      expect((await claim(inviter, await codeOf(friend))).json().code).toBe(ErrorCodes.INVITE_CODE_INVALID);
      expect(await balanceOf(friend)).toBe(0);
    });

    it('only new accounts can claim', async () => {
      const [inviter, old, paying] = [await loginAs(app), await loginAs(app), await loginAs(app)];
      const code = await codeOf(inviter);
      await dataSourceOf(app).query(`UPDATE users SET "createdAt" = "createdAt" - interval '8 days' WHERE id = $1`, [
        old.userId,
      ]);
      await dataSourceOf(app).getRepository(ServiceOrder).insert({
        id: 'SO_paid',
        userId: paying.userId,
        transactionId: 'SO_paid',
        serviceType: ServiceType.DTH,
        status: ServiceOrderStatus.SUCCESS,
        targetIdentifier: '1',
        amount: 100,
      });
      expect((await claim(old, code)).json().code).toBe(ErrorCodes.INVITE_NOT_ALLOWED);
      expect((await claim(paying, code)).json().code).toBe(ErrorCodes.INVITE_NOT_ALLOWED);
      expect((await get('/invites/me', old)).json().canClaim).toBe(false);
      expect(await balanceOf(inviter)).toBe(0);
    });

    it.each([
      ['the monthly limit', { monthlyLimitPerUser: 2 }, 'not_paid'],
      ['the budget', { budgetPaise: 1_400 }, 'earned'],
    ])('five friends paying at once never pass %s; everyone still joins', async (_, limit, others) => {
      await dataSourceOf(app).getRepository(RewardCampaign).update({ trigger: RewardTrigger.INVITE }, limit);
      const inviter = await loginAs(app);
      const code = await codeOf(inviter);
      const friends = [];
      for (let i = 0; i < 5; i++) friends.push(await loginAs(app));
      const replies = await Promise.all(friends.map((f) => claim(f, code)));

      expect(replies.map((r) => r.statusCode)).toEqual(Array(5).fill(200));
      await Promise.all(friends.map((f) => payAsFriend(app, f.userId)));
      expect(await balanceOf(inviter)).toBe(1_000);
      const referrals = await dataSourceOf(app).getRepository(Referral).find();
      expect(referrals.map((r) => r.status).sort()).toEqual([...Array(3).fill(others), 'paid', 'paid']);
    });

    it('if the credit fails, the invite stays earned and the sweep pays it', async () => {
      const [inviter, friend] = [await loginAs(app), await loginAs(app)];
      const code = await codeOf(inviter);
      jest.spyOn(app.get(WalletService), 'creditWallet').mockRejectedValueOnce(new Error('crash'));
      await claim(friend, code);
      await payAsFriend(app, friend.userId);
      expect((await campaign(RewardTrigger.INVITE)).spentPaise).toBe(0);
      expect((await referralOf(app, friend)).status).toBe('earned');
      expect(await app.get(InvitesService).sweep()).toBe(1);
      expect(await balanceOf(inviter)).toBe(500);
    });
  });

  describe('Scratch cards', () => {
    const cardsOf = async (user: LoggedInUser) => (await get('/rewards', user)).json();
    const scratch = (user: LoggedInUser, id: string) =>
      app.inject({ method: 'POST', url: `/rewards/${id}/scratch`, headers: authHeader(user.accessToken) });

    async function richUser() {
      const user = await loginAs(app);
      await seedBalance(app, user.userId, 1_000_000);
      return user;
    }

    async function waitForCard(user: LoggedInUser) {
      for (let i = 0; i < 50; i++) {
        const { items } = await cardsOf(user);
        if (items.length) return items[0];
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('no scratch card arrived');
    }

    it('the first recharge gives one card; it shows its amount and last day, and is paid once when scratched', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const user = await richUser();
      await recharge(user);
      const card = await waitForCard(user);

      expect(card).toMatchObject({ status: 'ready', kind: 'cash', amountPaise: 700, scratchedAt: null });
      const days = (Date.parse(card.expiresAt) - Date.parse(card.createdAt)) / 86_400_000;
      expect(days).toBeCloseTo(45, 2);
      const before = await balanceOf(user);

      const replies = await Promise.all(Array.from({ length: 6 }, () => scratch(user, card.id)));
      expect(replies.map((r) => r.statusCode)).toEqual(Array(6).fill(200));
      expect(replies[0].json()).toMatchObject({ kind: 'cash', amountPaise: 700 });
      expect(await balanceOf(user)).toBe(before + 700);

      await recharge(user, '9876543221');
      await app.get(RewardsScheduler).sweep();
      expect(await cardsOf(user)).toMatchObject({ items: [{ id: card.id }], toScratch: 0, wonPaise: 700 });
    });

    it('nobody can open or see another user’s card', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const [user, stranger] = [await richUser(), await loginAs(app)];
      await recharge(user);
      const card = await waitForCard(user);
      expect((await scratch(stranger, card.id)).statusCode).toBe(404);
      expect(await balanceOf(stranger)).toBe(0);
      expect((await cardsOf(stranger)).items).toEqual([]);
    });

    it('a failed or too small recharge gives nothing', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE, { minAmountPaise: 23_901 });
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const user = await richUser();
      await recharge(user);
      await recharge(user, '9876543212');
      await app.get(RewardsScheduler).sweep();
      expect((await cardsOf(user)).items).toEqual([]);
    });

    it('the sweep gives the card a crash lost, once, also with two servers', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_TOPUP);
      await seedPrize(app, RewardTrigger.FIRST_TOPUP);
      const user = await loginAs(app);

      const addTopup = (amount: number, status: string) =>
        dataSourceOf(app).query(
          `INSERT INTO wallet_topups ("userId", amount, gateway, "referenceId", status) VALUES ($1, $2, 'demo', $3, $4)`,
          [user.userId, amount, randomUUID(), status],
        );
      await addTopup(50_000, 'pending');
      await addTopup(5_000, 'success'); // below the minimum
      await app.get(RewardsScheduler).sweep();
      expect((await cardsOf(user)).items).toHaveLength(0);

      await addTopup(50_000, 'success');
      const cards = app.get(ScratchCardsService);
      const given = await Promise.all([cards.sweep(), cards.sweep()]);
      expect(given.reduce((a, b) => a + b)).toBe(1);
      expect((await cardsOf(user)).items).toMatchObject([{ trigger: 'FIRST_TOPUP' }]);
    });

    it('the sweep finds a first top-up that was credited days late', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_TOPUP);
      await seedPrize(app, RewardTrigger.FIRST_TOPUP);
      const { userId } = await loginAs(app);
      await dataSourceOf(app).query(
        `INSERT INTO wallet_topups ("userId", amount, gateway, "referenceId", status, "createdAt")
         VALUES ($1, 50000, 'demo', $2, 'success', now() - interval '10 days')`,
        [userId, randomUUID()],
      );
      expect(await app.get(ScratchCardsService).sweep()).toBe(1);
    });

    it('one card that fails does not keep the next user waiting, and a late settlement still counts', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const users = [await loginAs(app), await loginAs(app)];
      for (const [i, { userId }] of users.entries()) {
        await dataSourceOf(app)
          .getRepository(ServiceOrder)
          .insert({
            id: `SO_late${i}`,
            userId,
            transactionId: `SO_late${i}`,
            serviceType: ServiceType.DTH,
            status: ServiceOrderStatus.SUCCESS,
            targetIdentifier: '1',
            amount: 200,
            createdAt: new Date(Date.now() - (9 - i) * 86_400_000),
            completedAt: new Date(), // settled by staff today
          });
      }
      const cards = app.get(ScratchCardsService);
      jest.spyOn(cards, 'giveFor').mockRejectedValueOnce(new Error('bad row'));
      expect(await cards.sweep()).toBe(1);
      expect(await cards.sweep()).toBe(1);
      expect(await dataSourceOf(app).getRepository(ScratchCard).count()).toBe(2);
    });

    it('never promises more than the budget', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE, { budgetPaise: 1_000 });
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const users = [await richUser(), await richUser(), await richUser()];
      await Promise.all(users.map((u) => recharge(u)));
      await app.get(RewardsScheduler).sweep();
      expect(await dataSourceOf(app).getRepository(ScratchCard).count()).toBe(1);
      expect((await campaign(RewardTrigger.FIRST_RECHARGE)).spentPaise).toBe(700);
    });

    it('brand coupons: every winner gets their own code, and none is given when codes run out', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      const prize = await seedPrize(app, RewardTrigger.FIRST_RECHARGE, {
        kind: 'brand',
        amountPaise: 0,
        title: '₹100 off',
        brandName: 'Test Brand',
        usesUniqueCodes: true,
      });
      await dataSourceOf(app)
        .getRepository(RewardCouponCode)
        .insert([
          { prizeId: prize.id, code: 'AAA' },
          { prizeId: prize.id, code: 'BBB' },
        ]);
      const users = [await richUser(), await richUser(), await richUser()];
      await Promise.all(users.map((u) => recharge(u)));
      await app.get(RewardsScheduler).sweep();

      const opened = [];
      for (const user of users) {
        const [card] = (await cardsOf(user)).items;
        if (card) expect(card).not.toHaveProperty('couponCode'); // only after scratching
        if (card) opened.push((await scratch(user, card.id)).json());
        expect(await transactionsFor(app, user.userId)).toHaveLength(1); // the recharge only
      }
      expect(opened.map((c) => c.couponCode).sort()).toEqual(['AAA', 'BBB']);
    });

    it('if the credit fails the card stays closed and can be scratched again', async () => {
      await seedCampaign(app, RewardTrigger.FIRST_RECHARGE);
      await seedPrize(app, RewardTrigger.FIRST_RECHARGE);
      const user = await richUser();
      await recharge(user);
      const card = await waitForCard(user);
      const before = await balanceOf(user);
      jest.spyOn(app.get(WalletService), 'creditWallet').mockRejectedValueOnce(new Error('crash'));
      expect((await scratch(user, card.id)).statusCode).toBe(500);
      expect((await cardsOf(user)).toScratch).toBe(1);
      expect((await scratch(user, card.id)).statusCode).toBe(200);
      expect(await balanceOf(user)).toBe(before + 700);
    });
  });

  describe('CMS', () => {
    const as = async (role: CMSRole) => {
      const { email } = await createCmsUser(app, role);
      return cmsAuth(await cmsLogin(app, email));
    };

    it('only super admins change rewards; the owner is told and the change is audited', async () => {
      await seedCampaign(app, RewardTrigger.INVITE, { spentPaise: 5_000 });
      const url = '/cms/rewards/campaigns/INVITE';
      const editor = await as(CMSRole.EDITOR);
      expect((await app.inject({ method: 'GET', url: '/cms/rewards', headers: editor })).statusCode).toBe(200);
      const payload = { amountPaise: 1_000 };
      expect((await app.inject({ method: 'PATCH', url, headers: editor, payload })).statusCode).toBe(403);

      expect((await app.inject({ method: 'PATCH', url, headers: await as(CMSRole.ADMIN), payload })).statusCode).toBe(
        403,
      );
      const admin = await as(CMSRole.SUPER_ADMIN);
      expect((await app.inject({ method: 'PATCH', url, headers: admin, payload })).statusCode).toBe(200);
      const tooLow = await app.inject({ method: 'PATCH', url, headers: admin, payload: { budgetPaise: 4_000 } });
      expect(tooLow.json().code).toBe(ErrorCodes.CMS_REWARD_RULE);
      const sneaky = await app.inject({ method: 'PATCH', url, headers: admin, payload: { spentPaise: 0 } });
      expect(sneaky.statusCode).toBe(422);

      expect(await campaign(RewardTrigger.INVITE)).toMatchObject({ amountPaise: 1_000, spentPaise: 5_000 });
      const [{ alerts }] = await dataSourceOf(app).query(
        `SELECT count(*)::int AS alerts FROM cms_owner_alerts WHERE kind = 'rewards.changed'`,
      );
      const [{ audits }] = await dataSourceOf(app).query(
        `SELECT count(*)::int AS audits FROM cms_audit_log WHERE action = 'reward_campaign.update'`,
      );
      expect([alerts, audits]).toEqual([1, 1]);
    });

    it('adds and edits prizes and codes, and refuses ones that make no sense', async () => {
      await seedCampaign(app, RewardTrigger.INVITE);
      await seedCampaign(app, RewardTrigger.FIRST_TOPUP);
      const headers = await as(CMSRole.SUPER_ADMIN);
      const add = (payload: object, trigger = 'FIRST_TOPUP') =>
        app.inject({ method: 'POST', url: `/cms/rewards/campaigns/${trigger}/prizes`, headers, payload });

      expect((await add({ kind: 'cash', title: 'Nothing' })).statusCode).toBe(409);
      expect((await add({ kind: 'brand', title: 'No brand' })).statusCode).toBe(409);
      expect((await add({ kind: 'cash', title: 'Invite', amountPaise: 100 }, 'INVITE')).statusCode).toBe(409);
      const http = { kind: 'brand', title: 'Bad link', brandName: 'B', redeemUrl: 'javascript:alert(1)' };
      expect((await add(http)).statusCode).toBe(422);

      const made = await add({ kind: 'brand', title: '₹100 off', brandName: 'B', usesUniqueCodes: true });
      expect(made.statusCode).toBe(201);
      const { id } = made.json();
      const codes = await app.inject({
        method: 'POST',
        url: `/cms/rewards/prizes/${id}/codes`,
        headers,
        payload: { codes: ['A1', 'A2', 'A1', ' '] },
      });
      expect(codes.json()).toEqual({ added: 2, skipped: 2 });
      await app.inject({ method: 'PATCH', url: `/cms/rewards/prizes/${id}`, headers, payload: { isActive: false } });

      const overview = (await app.inject({ method: 'GET', url: '/cms/rewards', headers })).json();
      const topup = overview.find((c: { trigger: string }) => c.trigger === 'FIRST_TOPUP');
      expect(topup.prizes).toMatchObject([{ id, freeCodes: 2, isActive: false }]);
      expect(await dataSourceOf(app).getRepository(RewardPrize).count()).toBe(1);
    });
  });

  it('Postgres itself refuses a budget overrun, a second card and inviting yourself', async () => {
    const ds = dataSourceOf(app);
    const user = await loginAs(app);
    await seedCampaign(app, RewardTrigger.FIRST_TOPUP);
    const { id: prizeId } = await seedPrize(app, RewardTrigger.FIRST_TOPUP);
    await expect(ds.query(`UPDATE reward_campaigns SET "spentPaise" = "budgetPaise" + 1`)).rejects.toThrow('budget');
    const card = {
      userId: user.userId,
      trigger: RewardTrigger.FIRST_TOPUP,
      sourceId: 'x',
      prizeId,
      kind: 'cash',
      amountPaise: 1,
      title: 'x',
      expiresAt: new Date(),
    };
    await ds.getRepository(ScratchCard).insert({ ...card } as never);
    await expect(ds.getRepository(ScratchCard).insert({ ...card } as never)).rejects.toThrow(
      'UQ_scratch_cards_user_trigger',
    );
    await expect(
      ds
        .getRepository(Referral)
        .insert({ inviterId: user.userId, inviteeId: user.userId, code: 'X', expiresAt: new Date() }),
    ).rejects.toThrow('not_self');
  });
});
