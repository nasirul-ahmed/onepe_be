import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { PlanPriceAlert } from '@modules/database/entities/plan-price-alert.entity';
import { ServiceOrder, ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { InboxService } from '@modules/notification/inbox.service';
import { GatewayOrderError } from '@modules/payments/interfaces/payment-provider.interface';
import { CashfreeProvider } from '@modules/payments/providers/cashfree.provider';
import { RazorpayProvider } from '@modules/payments/providers/razorpay.provider';
import { MAX_TOPUP_CHECKS, TopupReconcileScheduler } from '@modules/payments/topup-reconcile.scheduler';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { DemoProvider } from '@modules/provider/providers/demo.provider';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CMSRole } from '@shared/enums/cms-enums';
import { PaymentStatus } from '@shared/enums/payment.enum';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { cmsLogin, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, ledgerFor, readWallet, truncateAllTables } from './support/db';
import { initiateRecharge, seedBalance, seededPlan, waitForOrder } from './support/recharge';

const PLAN_RUPEES = 239;
const PLAN_PAISE = 23_900;

/**
 * M11.2, M11.9, M12.1, M12.4 and I1/I2: the ways money could go wrong on a retry, a price change, a lost webhook or
 * a coding mistake. Real Postgres and Redis; only the gateway's HTTP calls are stubbed.
 */
describe('Money safety', () => {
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

  afterEach(async () => {
    jest.restoreAllMocks();
    // Plans are reference data that survives truncation: put back what a test changed.
    await dataSourceOf(app).query(
      `UPDATE mobile_plans SET amount = $1, "hiddenAt" = NULL, "isActive" = true WHERE amount = 299.5`,
      [PLAN_RUPEES],
    );
    await dataSourceOf(app).query(`UPDATE mobile_plans SET "hiddenAt" = NULL, "isActive" = true`);
  });

  async function customer(balancePaise: number) {
    const user = await loginAs(app);
    await seedBalance(app, user.userId, balancePaise);
    return user;
  }

  const ordersOf = (userId: string) => dataSourceOf(app).getRepository(ServiceOrder).findBy({ userId });

  describe('Recharge: the same request never creates two orders (M11.2)', () => {
    it('a repeat gets the first order back and holds no more money', async () => {
      const { userId, accessToken } = await customer(100_000);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const request = { mobileNumber: '9876543213', plan, clientRequestId: randomUUID() }; // …3 stays pending

      const first = await initiateRecharge(app, accessToken, request);
      const second = await initiateRecharge(app, accessToken, request);

      expect(first.statusCode).toBe(201);
      expect(second.statusCode).toBe(201);
      expect(second.json().orderId).toBe(first.json().orderId);
      // Lets the app tell an old order from the one it just asked for.
      const [order] = await ordersOf(userId);
      expect(first.json().madeAt).toBeUndefined();
      expect(second.json().madeAt).toBe(order.createdAt.toISOString());
      expect(await ordersOf(userId)).toHaveLength(1);
      expect((await readWallet(app, userId)).heldBalance).toBe(PLAN_PAISE);
    });

    it.each([
      ['money for only one', PLAN_PAISE],
      ['money for many', 500_000],
    ])('eight at the same moment, with %s: one order, one hold, eight equal answers', async (_, balance) => {
      const { userId, accessToken } = await customer(balance);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const request = { mobileNumber: '9876543213', plan, clientRequestId: randomUUID() };

      const replies = await Promise.all(Array.from({ length: 8 }, () => initiateRecharge(app, accessToken, request)));

      expect(replies.map((r) => r.statusCode)).toEqual(Array(8).fill(201));
      expect(new Set(replies.map((r) => r.json().orderId)).size).toBe(1);
      expect(await ordersOf(userId)).toHaveLength(1);
      const wallet = await readWallet(app, userId);
      expect(wallet).toMatchObject({ balance, heldBalance: PLAN_PAISE });
      expect(await ledgerFor(app, wallet.id)).toHaveLength(1);
    });

    it('still answers with the order after the price changed or recharges were switched off', async () => {
      const { userId, accessToken } = await customer(100_000);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const request = { mobileNumber: '9876543213', plan, clientRequestId: randomUUID() };
      const { orderId } = (await initiateRecharge(app, accessToken, request)).json();

      await dataSourceOf(app).getRepository(MobilePlan).update(plan.id, { amount: 299.5 });
      jest.spyOn(app.get(ProviderFactory), 'canTakeNewOrders').mockReturnValue(false);
      const again = await initiateRecharge(app, accessToken, request);

      expect(again.json().orderId).toBe(orderId);
      expect(await ordersOf(userId)).toHaveLength(1);
    });

    it('refuses an id that was used for another recharge, and keeps ids separate per user', async () => {
      const first = await customer(100_000);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const clientRequestId = randomUUID();
      await initiateRecharge(app, first.accessToken, { mobileNumber: '9876543213', plan, clientRequestId });

      const reused = await initiateRecharge(app, first.accessToken, {
        mobileNumber: '9876543223',
        plan,
        clientRequestId,
      });
      expect(reused.statusCode).toBe(409);
      expect(reused.json().code).toBe(ErrorCodes.REQUEST_ID_REUSED);

      const other = await customer(100_000);
      const theirs = await initiateRecharge(app, other.accessToken, {
        mobileNumber: '9876543213',
        plan,
        clientRequestId,
      });
      expect(theirs.statusCode).toBe(201);
      expect(await ordersOf(other.userId)).toHaveLength(1);
    });

    it('a refused request can be sent again with the same id once the cause is gone', async () => {
      const { userId, accessToken } = await customer(100);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const request = { mobileNumber: '9876543213', plan, clientRequestId: randomUUID() };
      expect((await initiateRecharge(app, accessToken, request)).json().code).toBe(ErrorCodes.INSUFFICIENT_BALANCE);

      await seedBalance(app, userId, 100_000);
      expect((await initiateRecharge(app, accessToken, request)).statusCode).toBe(201);
      expect(await ordersOf(userId)).toHaveLength(1);
    });

    it('needs a request id and the price the user saw', async () => {
      const { accessToken } = await customer(100_000);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const res = await app.inject({
        method: 'POST',
        url: '/services/mobile-recharge/initiate',
        headers: authHeader(accessToken),
        payload: { mobileNumber: '9876543211', operatorId: 'JIO', planId: plan.id },
      });
      expect(res.statusCode).toBe(422);
    });
  });

  describe('Recharge: a changed price is never charged silently (M11.9)', () => {
    async function refusedForPrice() {
      const user = await customer(100_000);
      const plan = await seededPlan(app, PLAN_RUPEES);
      // The app's list is cached with the old price; the plan then changes.
      const list = () =>
        app.inject({
          method: 'GET',
          url: '/plans?operatorId=JIO&circleId=MADHYA_PRADESH',
          headers: authHeader(user.accessToken),
        });
      await list();
      await dataSourceOf(app).getRepository(MobilePlan).update(plan.id, { amount: 299.5 });
      const send = () =>
        initiateRecharge(app, user.accessToken, { mobileNumber: '9876543211', plan, expectedAmount: PLAN_RUPEES });
      return { user, plan, send, list, res: await send() };
    }

    /** The alert is written just after the customer is answered. */
    async function alertWhen(done: (alert: PlanPriceAlert) => boolean): Promise<PlanPriceAlert> {
      for (let i = 0; i < 50; i++) {
        const [alert] = await dataSourceOf(app).getRepository(PlanPriceAlert).find();
        if (alert && done(alert)) return alert;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('no such alert');
    }

    it('refuses, says the new price, and touches no money', async () => {
      const { user, res } = await refusedForPrice();

      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: ErrorCodes.PLAN_PRICE_CHANGED, currentAmount: 299.5 });
      expect(res.json().message).toContain('₹299.50');
      expect(await ordersOf(user.userId)).toHaveLength(0);
      const wallet = await readWallet(app, user.userId);
      expect(wallet).toMatchObject({ balance: 100_000, heldBalance: 0 });
      expect(await ledgerFor(app, wallet.id)).toHaveLength(0);
    });

    it('the plan list shows the new price straight away, and agreeing to it charges exactly that', async () => {
      const { user, plan, list } = await refusedForPrice();
      const shown = (await list()).json().find((p: { id: string }) => p.id === plan.id);
      expect(Number(shown.amount)).toBe(299.5);

      const res = await initiateRecharge(app, user.accessToken, {
        mobileNumber: '9876543211',
        plan,
        expectedAmount: 299.5,
      });
      expect(res.statusCode).toBe(201);
      await waitForOrder(app, res.json().orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);
      expect(await readWallet(app, user.userId)).toMatchObject({ balance: 100_000 - 29_950, heldBalance: 0 });
    });

    it('a cheaper plan is asked about too', async () => {
      const { accessToken } = await customer(100_000);
      const plan = await seededPlan(app, PLAN_RUPEES);
      const res = await initiateRecharge(app, accessToken, { mobileNumber: '9876543211', plan, expectedAmount: 500 });
      expect(res.json()).toMatchObject({ code: ErrorCodes.PLAN_PRICE_CHANGED, currentAmount: PLAN_RUPEES });
    });

    it('raises one alert per plan and price for staff, counting the customers it stopped', async () => {
      const { plan, send } = await refusedForPrice();
      await send();

      const alert = await alertWhen((a) => a.refusedCount === 2);
      expect(alert).toMatchObject({ planId: plan.id, shownPaise: PLAN_PAISE, currentPaise: 29_950, reviewedAt: null });
      const told = await dataSourceOf(app).query(`SELECT kind FROM cms_owner_alerts`);
      expect(told).toEqual([{ kind: 'plan.price_changed' }]);
    });

    it('staff can stop selling the plan, sell it again and close the alert; viewers can only look', async () => {
      const { user, plan } = await refusedForPrice();
      const { id } = await alertWhen(() => true);
      const as = async (role: CMSRole) => (await cmsLogin(app, (await createCmsUser(app, role)).email)).accessToken;
      const admin = await as(CMSRole.ADMIN);
      const viewer = await as(CMSRole.VIEWER);
      const post = (token: string, path: string, payload: object = {}) =>
        app.inject({
          method: 'POST',
          url: `/cms/plan-price-alerts/${id}/${path}`,
          headers: authHeader(token),
          payload,
        });
      const list = async (state: string) =>
        (
          await app.inject({
            method: 'GET',
            url: `/cms/plan-price-alerts?state=${state}`,
            headers: authHeader(viewer),
          })
        ).json().items;

      expect(await list('open')).toMatchObject([{ id, livePricePaise: 29_950, planState: 'on_sale' }]);
      expect((await post(viewer, 'review', { note: 'looks fine' })).statusCode).toBe(403);
      expect((await post(viewer, 'plan-visibility', { hidden: true })).statusCode).toBe(403);

      expect((await post(admin, 'plan-visibility', { hidden: true })).statusCode).toBe(200);
      expect((await list('open'))[0].planState).toBe('hidden');
      const hidden = await initiateRecharge(app, user.accessToken, {
        mobileNumber: '9876543211',
        plan,
        expectedAmount: 299.5,
      });
      expect(hidden.statusCode).toBe(409);
      expect(hidden.json().code).toBe(ErrorCodes.PLAN_UNAVAILABLE);
      expect((await readWallet(app, user.userId)).heldBalance).toBe(0);

      expect((await post(admin, 'plan-visibility', { hidden: false })).statusCode).toBe(200);
      expect((await post(admin, 'refresh-plans')).statusCode).toBe(409); // no plans provider in tests
      expect((await post(admin, 'review', { note: 'Checked with the operator' })).statusCode).toBe(200);
      expect((await post(admin, 'review', { note: 'Checked twice' })).statusCode).toBe(409);
      expect(await list('open')).toEqual([]);
      expect(await list('reviewed')).toMatchObject([{ id, reviewNote: 'Checked with the operator' }]);

      const audit = await dataSourceOf(app).query(
        `SELECT action FROM cms_audit_log WHERE action LIKE 'plan%' ORDER BY "createdAt"`,
      );
      expect(audit.map((a: { action: string }) => a.action)).toEqual([
        'plan.hide',
        'plan.show',
        'plan_price_alert.review',
      ]);
    });
  });

  it('I1: with no provider switched on when processing starts, the money goes back at once', async () => {
    const { userId, accessToken } = await customer(100_000);
    const providers = app.get(ProviderFactory);
    jest.spyOn(providers, 'canTakeNewOrders').mockReturnValue(true);
    jest.spyOn(providers, 'forNewOrder').mockReturnValue(undefined);

    const res = await initiateRecharge(app, accessToken, {
      mobileNumber: '9876543211',
      plan: await seededPlan(app, PLAN_RUPEES),
    });
    const order = await waitForOrder(app, res.json().orderId, (o) => o.status === ServiceOrderStatus.FAILED);

    expect(order.providerId).toBeNull();
    expect(await readWallet(app, userId)).toMatchObject({ balance: 100_000, heldBalance: 0 });
  });

  it('an order parked while the provider was slow is polled again once the provider answers', async () => {
    const { accessToken } = await customer(100_000);
    const orders = dataSourceOf(app).getRepository(ServiceOrder);
    const demo = app.get(DemoProvider);
    const answer = demo.processRequest.bind(demo);
    jest.spyOn(demo, 'processRequest').mockImplementation(async (request) => {
      await orders.update({ status: ServiceOrderStatus.PROCESSING }, { needsReviewAt: new Date() }); // the sweep
      return answer(request);
    });

    const res = await initiateRecharge(app, accessToken, {
      mobileNumber: '9876543213', // …3 stays pending
      plan: await seededPlan(app, PLAN_RUPEES),
    });
    const order = await waitForOrder(app, res.json().orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    expect(order.providerReferenceId).toBeTruthy();
    expect(order.needsReviewAt).toBeNull();
  });

  describe('Postgres refuses impossible wallets, whatever the code does (M12.4)', () => {
    it.each([
      ['a negative balance', 'balance = -1'],
      ['a negative hold', '"heldBalance" = -1'],
      ['more held than there is', '"heldBalance" = balance + 1'],
      ['a balance below what is held', '"heldBalance" = 500, balance = 499'],
    ])('%s', async (_, change) => {
      const { userId } = await customer(1_000);
      await expect(
        dataSourceOf(app).query(`UPDATE wallets SET ${change} WHERE "userId" = $1`, [userId]),
      ).rejects.toMatchObject({ code: '23514' });
      expect(await readWallet(app, userId)).toMatchObject({ balance: 1_000, heldBalance: 0 });
    });
  });

  describe('Top-ups', () => {
    const RUPEES = 500;
    const PAISE = 50_000;
    type Sdk = {
      PGCreateOrder: (request: { order_id: string }) => Promise<unknown>;
      PGFetchOrder: (id: string) => Promise<unknown>;
      PGOrderFetchPayments: (id: string) => Promise<unknown>;
      PGOrderFetchRefunds: (id: string) => Promise<unknown>;
    };
    const sdk = () => (app.get(CashfreeProvider) as unknown as { client: Sdk }).client;
    const orderReply = (id: string) => ({
      data: { order_id: id, order_status: 'ACTIVE', order_currency: 'INR', payment_session_id: `session_${id}` },
    });

    const start = (accessToken: string, clientRequestId: string, amount = RUPEES) =>
      app.inject({
        method: 'POST',
        url: '/wallet/topup-initiate',
        headers: authHeader(accessToken),
        payload: { amount, clientRequestId },
      });
    const rows = (userId: string) => dataSourceOf(app).getRepository(WalletTopups).findBy({ userId });
    const sendable = () => jest.spyOn(sdk(), 'PGCreateOrder').mockImplementation(async (r) => orderReply(r.order_id));

    /** Makes a top-up old enough for the reconcile job, and due now. */
    const age = (id: string, checks = 0) =>
      dataSourceOf(app).query(
        `UPDATE wallet_topups SET "createdAt" = now() - interval '10 minutes', "nextRetryAt" = NULL, "retryCount" = $2
          WHERE id = $1`,
        [id, checks],
      );
    const gatewaySays = (
      orderStatus: string,
      payments: { payment_status: string; payment_amount?: number }[],
      refunds: string[] = [],
    ) => {
      jest.spyOn(sdk(), 'PGOrderFetchRefunds').mockResolvedValue({ data: refunds.map((s) => ({ refund_status: s })) });
      jest.spyOn(sdk(), 'PGFetchOrder').mockResolvedValue({ data: { order_status: orderStatus } });
      jest.spyOn(sdk(), 'PGOrderFetchPayments').mockResolvedValue({
        data: payments.map((p) => ({ cf_payment_id: 777, payment_amount: RUPEES, ...p })),
      });
    };
    const reconcile = () => app.get(TopupReconcileScheduler).reconcilePending();

    it('a repeat opens the same checkout; so do six at the same moment', async () => {
      const create = sendable();
      const { userId, accessToken } = await customer(0);
      const id = randomUUID();

      const replies = await Promise.all(Array.from({ length: 6 }, () => start(accessToken, id)));
      const later = await start(accessToken, id);

      expect(replies.map((r) => r.statusCode)).toEqual(Array(6).fill(201));
      for (const reply of replies) expect(reply.json()).toEqual(later.json());
      expect(later.json()).toMatchObject({ amount: PAISE, gateway: 'cashfree' });
      expect(later.json().paymentSessionId).toBe(`session_${later.json().gatewayOrderId}`);
      expect(await rows(userId)).toHaveLength(1);
      // Every call to the gateway named the same order, so only one order exists there.
      expect(new Set(create.mock.calls.map(([request]) => request.order_id)).size).toBe(1);
    });

    it('refuses the same id for another amount', async () => {
      sendable();
      const { accessToken } = await customer(0);
      const id = randomUUID();
      await start(accessToken, id);
      const res = await start(accessToken, id, 900);
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe(ErrorCodes.REQUEST_ID_REUSED);
    });

    it('I2: no answer from the gateway is not a failure; the retry finishes the same top-up', async () => {
      const create = sendable().mockRejectedValueOnce(new Error('timeout of 20000ms exceeded'));
      const { userId, accessToken } = await customer(0);
      const id = randomUUID();

      const first = await start(accessToken, id);
      expect(first.statusCode).toBe(503);
      expect((await rows(userId)).map((r) => r.status)).toEqual([PaymentStatus.PENDING]);

      const second = await start(accessToken, id);
      expect(second.statusCode).toBe(201);
      expect(await rows(userId)).toHaveLength(1);
      expect(create.mock.calls[0][0].order_id).toBe(create.mock.calls[1][0].order_id);
    });

    it('uses the order an earlier try already created when the gateway reports a conflict', async () => {
      sendable().mockRejectedValueOnce({ response: { status: 409, data: { message: 'order already exists' } } });
      jest.spyOn(sdk(), 'PGFetchOrder').mockImplementation(async (id) => orderReply(id));
      const { accessToken } = await customer(0);
      const res = await start(accessToken, randomUUID());
      expect(res.statusCode).toBe(201);
      expect(res.json().paymentSessionId).toMatch(/^session_/);
    });

    it('a definite refusal ends the top-up, and its id cannot be used again', async () => {
      sendable().mockRejectedValueOnce({ response: { status: 400, data: { message: 'bad phone' } } });
      const { userId, accessToken } = await customer(0);
      const id = randomUUID();
      expect((await start(accessToken, id)).statusCode).toBe(502);
      expect((await rows(userId))[0].status).toBe(PaymentStatus.FAILED);
      const again = await start(accessToken, id);
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe(ErrorCodes.PAYMENT_ALREADY_PROCESSED);
    });

    it('only a clear 4xx counts as a refusal', () => {
      const refused = (status?: number) => GatewayOrderError.fromStatus('x', status).refused;
      expect([400, 401, 422].map(refused)).toEqual([true, true, true]);
      expect([undefined, 408, 409, 429, 500, 503].map(refused)).toEqual(Array(6).fill(false));
    });

    describe('M12.1: when the webhook never comes', () => {
      async function openTopup() {
        sendable();
        const user = await customer(0);
        const order = (await start(user.accessToken, randomUUID())).json();
        await age(order.topupId);
        return { ...user, ...order } as typeof user & { topupId: string; gatewayOrderId: string };
      }
      const status = async (userId: string) => (await rows(userId))[0].status;
      /** On the notifications page. They are written just after the payment settles. */
      async function waitForTitles(userId: string, expected: string[]) {
        const titles = async () => (await app.get(InboxService).list(userId, 1, 10)).items.map((item) => item.title);
        for (let i = 0; i < 100 && (await titles()).length < expected.length; i++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        expect(await titles()).toEqual(expected);
      }

      it('says nothing about a checkout the user left without paying', async () => {
        const { userId } = await openTopup();
        gatewaySays('EXPIRED', []);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.FAILED);
        await new Promise((resolve) => setTimeout(resolve, 300)); // time for a wrong one to arrive
        await waitForTitles(userId, []);
      });

      it('credits a payment the gateway confirms, exactly once, even with several instances asking', async () => {
        const { userId } = await openTopup();
        gatewaySays('PAID', [{ payment_status: 'FAILED' }, { payment_status: 'SUCCESS' }]);

        await Promise.all([reconcile(), reconcile(), reconcile()]);
        await dataSourceOf(app).query(`UPDATE wallet_topups SET "nextRetryAt" = NULL, "retryCount" = 0`);
        await reconcile();

        expect(await status(userId)).toBe(PaymentStatus.SUCCESS);
        const wallet = await readWallet(app, userId);
        expect(wallet.balance).toBe(PAISE);
        expect(await ledgerFor(app, wallet.id)).toHaveLength(1);
      });

      it.each(['SUCCESS', 'PENDING', 'ONHOLD'])('never credits a payment with a refund that is %s', async (refund) => {
        const { userId } = await openTopup();
        gatewaySays('PAID', [{ payment_status: 'SUCCESS' }], [refund]);
        await reconcile();
        const [row] = await rows(userId);
        expect(row.status).toBe(PaymentStatus.FAILED);
        expect(row.reviewReason).toMatch(/refunded at the gateway/);
        await waitForTitles(userId, ['Adding money failed']);
        expect((await readWallet(app, userId)).balance).toBe(0);
      });

      it('credits when the refund was cancelled', async () => {
        const { userId } = await openTopup();
        gatewaySays('PAID', [{ payment_status: 'SUCCESS' }], ['CANCELLED']);
        await reconcile();
        expect((await readWallet(app, userId)).balance).toBe(PAISE);
      });

      it.each([
        ['captured in full', { status: 'captured', amount_refunded: 0 }, false],
        ['partly refunded', { status: 'captured', amount_refunded: 100 }, true],
        ['refunded', { status: 'refunded', amount_refunded: PAISE }, true],
      ])('Razorpay: a payment %s', async (_, payment, refunded) => {
        const razorpay = app.get(RazorpayProvider);
        jest.spyOn(razorpay as never, 'client', 'get').mockReturnValue({
          orders: { fetchPayments: async () => ({ items: [{ id: 'pay_1', amount: PAISE, ...payment }] }) },
        } as never);
        const state = await razorpay.fetchOrderState('order_1');
        expect(!!state.refunded).toBe(refunded);
        expect(state.payment?.amount).toBe(refunded ? undefined : PAISE);
      });

      it('asks a person about a failed top-up too when its last check gets no answer', async () => {
        const { userId, topupId } = await openTopup();
        gatewaySays('EXPIRED', []);
        await reconcile();
        await age(topupId, MAX_TOPUP_CHECKS - 1);
        jest.spyOn(sdk(), 'PGFetchOrder').mockRejectedValue(new Error('gateway down'));
        await reconcile();
        expect((await rows(userId))[0].reviewReason).toMatch(/never said whether this was paid/);
      });

      it('asks a person when the server stopped during the last check, but not about finished ones', async () => {
        const { userId, topupId } = await openTopup();
        const setDue = (due: string) =>
          dataSourceOf(app).query(
            `UPDATE wallet_topups SET "retryCount" = ${MAX_TOPUP_CHECKS}, "nextRetryAt" = ${due} WHERE id = $1`,
            [topupId],
          );
        await setDue('NULL');
        await reconcile();
        expect((await rows(userId))[0].reviewReason).toBeNull();
        await setDue(`now() - interval '1 minute'`);
        await reconcile();
        expect((await rows(userId))[0].reviewReason).toMatch(/never said whether this was paid/);
      });

      it('leaves young top-ups alone', async () => {
        sendable();
        const { accessToken } = await customer(0);
        await start(accessToken, randomUUID());
        const ask = jest.spyOn(sdk(), 'PGFetchOrder');
        await reconcile();
        expect(ask).not.toHaveBeenCalled();
      });

      it('never credits an amount that differs from the order', async () => {
        const { userId } = await openTopup();
        gatewaySays('PAID', [{ payment_status: 'SUCCESS', payment_amount: 1 }]);
        await reconcile();
        const [row] = await rows(userId);
        expect(row.status).toBe(PaymentStatus.PENDING);
        expect(row.reviewReason).toMatch(/differs from the order amount/);
        expect((await readWallet(app, userId)).balance).toBe(0);
      });

      it('closes an expired order, and still credits if the money arrives after all', async () => {
        const { userId, topupId } = await openTopup();
        gatewaySays('EXPIRED', []);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.FAILED);

        await age(topupId);
        gatewaySays('PAID', [{ payment_status: 'SUCCESS' }]);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.SUCCESS);
        expect((await readWallet(app, userId)).balance).toBe(PAISE);
      });

      it('waits while a payment is undecided or the gateway is down, then asks a person', async () => {
        const { userId, topupId } = await openTopup();
        gatewaySays('ACTIVE', [{ payment_status: 'PENDING' }]);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.PENDING);

        await age(topupId);
        jest.spyOn(sdk(), 'PGFetchOrder').mockRejectedValue(new Error('gateway down'));
        await reconcile();
        expect((await rows(userId))[0]).toMatchObject({ status: PaymentStatus.PENDING, reviewReason: null });

        await age(topupId, MAX_TOPUP_CHECKS - 1);
        await reconcile();
        const [row] = await rows(userId);
        expect(row.status).toBe(PaymentStatus.PENDING);
        expect(row.reviewReason).toMatch(/never said whether this was paid/);
      });

      it('gives up on an abandoned checkout after the last check', async () => {
        const { userId, topupId } = await openTopup();
        gatewaySays('ACTIVE', []);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.PENDING);
        await age(topupId, MAX_TOPUP_CHECKS - 1);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.FAILED);
      });

      it('closes a top-up whose gateway order was never handed to the app', async () => {
        sendable().mockRejectedValueOnce(new Error('socket hang up'));
        const { userId, accessToken } = await customer(0);
        await start(accessToken, randomUUID());
        await age((await rows(userId))[0].id);
        await reconcile();
        expect(await status(userId)).toBe(PaymentStatus.FAILED);
      });
    });
  });
});
