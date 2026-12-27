import { CmsAuditLog } from '@modules/database/entities/cms-audit-log.entity';
import { PaymentGatewayEntity } from '@modules/database/entities/payment-gateway.entity';
import { RechargeProviderEntity } from '@modules/database/entities/recharge-provider.entity';
import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { PaymentGatewaySettingsService } from '@modules/payments/payment-gateway-settings.service';
import { CashfreeProvider } from '@modules/payments/providers/cashfree.provider';
import { ProviderStatsService } from '@modules/provider/provider-stats.service';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CMSRole } from '@shared/enums/cms-enums';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { randomUUID } from 'crypto';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { cmsAuth, cmsLogin, CmsSession, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, readWallet, topupsFor, truncateAllTables } from './support/db';
import { initiateRecharge, makeDueForPoll, readOrder, seedBalance, seededPlan, waitForOrder } from './support/recharge';

/**
 * Phase C: gateways and recharge providers switched and configured from the CMS, credentials still in env.
 * Test env: Cashfree has (dummy) credentials and is the env default, Razorpay has none, the demo gateway is allowed.
 * Only Cashfree's outbound create-order call is stubbed.
 */
describe('Payment gateway and recharge provider config (Phase C)', () => {
  let app: NestFastifyApplication;
  let admin: CmsSession;
  let sentToCashfree: Record<string, any> | undefined;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
    admin = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
    sentToCashfree = undefined;
    const client = (app.get(CashfreeProvider) as unknown as { client: { PGCreateOrder: (req: unknown) => unknown } })
      .client;
    jest.spyOn(client, 'PGCreateOrder').mockImplementation(async (req) => {
      sentToCashfree = req as Record<string, any>;
      return { data: { order_id: sentToCashfree.order_id, order_currency: 'INR', payment_session_id: 'session_test' } };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const cms = (method: 'GET' | 'PATCH' | 'POST' | 'PUT', url: string, payload?: unknown, session = admin) =>
    app.inject({ method, url, headers: cmsAuth(session), payload: payload as Record<string, unknown> });

  // Sorted here: Postgres orders an enum column by declaration order, not alphabetically.
  const gatewayRows = async () =>
    (await dataSourceOf(app).getRepository(PaymentGatewayEntity).find()).sort((a, b) => a.name.localeCompare(b.name));

  async function startTopup(rupees = 500) {
    const user = await loginAs(app);
    const res = await app.inject({
      method: 'POST',
      url: '/wallet/topup-initiate',
      headers: authHeader(user.accessToken),
      payload: { amount: rupees, clientRequestId: randomUUID() },
    });
    return { ...user, res };
  }

  const validConfig = (overrides: Record<string, unknown> = {}) => ({
    version: 1,
    limits: { minAmountPaise: 100, maxAmountPaise: 5_000_000 },
    checkout: { paymentMethods: [] },
    ...overrides,
  });

  it('first boot copies today’s env: Cashfree default, demo on, Razorpay off; the demo provider on', async () => {
    const rows = await gatewayRows();
    expect(rows.map((r) => [r.name, r.isActive, r.isDefault])).toEqual([
      [PaymentGateway.CASHFREE, true, true],
      [PaymentGateway.DEMO, true, false],
      [PaymentGateway.RAZORPAY, false, false],
    ]);
    const providers = await dataSourceOf(app).getRepository(RechargeProviderEntity).find();
    expect(providers.map((p) => [p.code, p.isActive])).toEqual([['DEMO', true]]);

    const { res } = await startTopup();
    expect(res.statusCode).toBe(201);
    expect(res.json().gateway).toBe(PaymentGateway.CASHFREE);
  });

  it('every CMS role can read; only super admins and admins can change; no secret is ever returned', async () => {
    const viewer = await cmsLogin(app, (await createCmsUser(app, CMSRole.VIEWER)).email);
    const editor = await cmsLogin(app, (await createCmsUser(app, CMSRole.EDITOR)).email);

    const list = await cms('GET', '/cms/payment-gateways', undefined, viewer);
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(TEST_ENV.CASHFREE_SECRET_KEY);
    expect(list.body).not.toContain(TEST_ENV.CASHFREE_APP_ID);
    const razorpay = list.json().items.find((g: { name: string }) => g.name === 'razorpay');
    expect(razorpay).toMatchObject({ running: false, unavailableReason: 'No razorpay credentials in env' });

    expect((await cms('GET', '/cms/recharge-providers', undefined, viewer)).statusCode).toBe(200);
    expect((await cms('PATCH', '/cms/payment-gateways/demo', { isActive: false }, editor)).statusCode).toBe(403);
    expect((await cms('PATCH', '/cms/recharge-providers/DEMO', { isActive: false }, viewer)).statusCode).toBe(403);
    expect((await cms('PUT', '/cms/payment-gateways/demo/config', { config: validConfig() }, editor)).statusCode).toBe(
      403,
    );

    // A customer token is no CMS token.
    const customer = await loginAs(app);
    const res = await app.inject({
      method: 'GET',
      url: '/cms/payment-gateways',
      headers: authHeader(customer.accessToken),
    });
    expect(res.statusCode).toBe(401);
  });

  it('switching off the default needs a successor while one can run; the switch is audited', async () => {
    const refused = await cms('PATCH', '/cms/payment-gateways/cashfree', { isActive: false });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe(ErrorCodes.CMS_PAYMENT_CONFIG_RULE);

    const ok = await cms('PATCH', '/cms/payment-gateways/cashfree', { isActive: false, newDefault: 'demo' });
    expect(ok.statusCode).toBe(200);
    expect((await gatewayRows()).filter((r) => r.isDefault).map((r) => r.name)).toEqual([PaymentGateway.DEMO]);

    const { res } = await startTopup();
    expect(res.json().gateway).toBe(PaymentGateway.DEMO);

    const audit = await dataSourceOf(app)
      .getRepository(CmsAuditLog)
      .findOneByOrFail({ action: 'payment_gateway.update', entityId: 'cashfree' });
    expect(audit.cmsUserEmail).toBe(admin.email);
    expect(JSON.stringify(audit.after)).toContain('"isDefault":true');
  });

  it('a gateway without credentials, or one not switched on, cannot become default', async () => {
    const razorpayOn = await cms('PATCH', '/cms/payment-gateways/razorpay', { isActive: true });
    expect(razorpayOn.statusCode).toBe(409);
    expect(razorpayOn.json().message).toMatch(/No razorpay credentials in env/);
    expect((await cms('POST', '/cms/payment-gateways/razorpay/make-default')).statusCode).toBe(409);

    await cms('PATCH', '/cms/payment-gateways/demo', { isActive: false });
    expect((await cms('POST', '/cms/payment-gateways/demo/make-default')).json().message).toMatch(/Switch demo on/);
    expect((await cms('PATCH', '/cms/payment-gateways/paypal', { isActive: true })).statusCode).toBe(400);
  });

  it('switching off a gateway stops new top-ups only: its open top-up is still credited by its webhook', async () => {
    await cms('POST', '/cms/payment-gateways/demo/make-default');
    const { userId, accessToken, res } = await startTopup(500);
    const { gatewayOrderId } = res.json();

    // Demo off (Cashfree takes over), then the demo payment completes.
    expect(
      (await cms('PATCH', '/cms/payment-gateways/demo', { isActive: false, newDefault: 'cashfree' })).statusCode,
    ).toBe(200);
    const done = await app.inject({
      method: 'POST',
      url: `/demo/payments/${gatewayOrderId}/complete`,
      headers: authHeader(accessToken),
      payload: { outcome: 'success' },
    });
    expect(done.json()).toMatchObject({ deliveries: [201], topupStatus: PaymentStatus.SUCCESS });
    expect((await readWallet(app, userId)).balance).toBe(50_000);
  });

  it('with every gateway off, top-ups pause with a 503 and nothing is written', async () => {
    await cms('PATCH', '/cms/payment-gateways/demo', { isActive: false });
    // Cashfree is now the only one that can run, so switching it off needs no successor and pauses top-ups.
    expect((await cms('PATCH', '/cms/payment-gateways/cashfree', { isActive: false })).statusCode).toBe(200);

    const { userId, res } = await startTopup();
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe(ErrorCodes.TOPUPS_UNAVAILABLE);
    expect(await topupsFor(app, userId)).toHaveLength(0);
    expect(sentToCashfree).toBeUndefined();
  });

  it('two defaults are impossible, even by direct SQL, and concurrent switches leave exactly one', async () => {
    await expect(
      dataSourceOf(app).query(`UPDATE payment_gateways SET "isDefault" = true WHERE name = 'demo'`),
    ).rejects.toThrow(/UQ_payment_gateways_single_default/);

    const results = await Promise.all([
      cms('POST', '/cms/payment-gateways/demo/make-default'),
      cms('POST', '/cms/payment-gateways/cashfree/make-default'),
      cms('POST', '/cms/payment-gateways/demo/make-default'),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect((await gatewayRows()).filter((r) => r.isDefault)).toHaveLength(1);
  });

  it('config validation reports every problem by path and refuses secrets and unknown keys', async () => {
    const res = await cms('POST', '/cms/payment-gateways/razorpay/config/validate', {
      config: {
        version: 2,
        limits: { minAmountPaise: '100', maxAmountPaise: 99_000_000 },
        checkout: { paymentMethods: ['upi', 'bitcoin'] },
        apiKey: 'rzp_live_x',
      },
    });
    expect(res.statusCode).toBe(200);
    const { valid, issues } = res.json();
    expect(valid).toBe(false);
    const paths = issues.map((i: { path: string }) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'version',
        'limits.minAmountPaise',
        'limits.maxAmountPaise',
        'checkout.paymentMethods',
        'apiKey',
      ]),
    );
    expect(issues.find((i: { path: string }) => i.path === 'apiKey').message).toMatch(/belong in env/);

    // Shape is fine but the rules are not: min above max, and Razorpay can't filter methods server-side.
    const rules = await cms('POST', '/cms/payment-gateways/razorpay/config/validate', {
      config: validConfig({
        limits: { minAmountPaise: 5000, maxAmountPaise: 1000 },
        checkout: { paymentMethods: ['upi'] },
      }),
    });
    expect(rules.json().issues.map((i: { path: string }) => i.path)).toEqual([
      'limits.minAmountPaise',
      'checkout.paymentMethods',
    ]);

    // A save with the same document is refused and stores nothing.
    const before = (await gatewayRows()).find((r) => r.name === 'razorpay')?.config;
    const save = await cms('PUT', '/cms/payment-gateways/razorpay/config', { config: { apiKey: 'x' } });
    expect(save.statusCode).toBe(422);
    expect(save.json().code).toBe(ErrorCodes.CMS_PAYMENT_CONFIG_INVALID);
    expect((await gatewayRows()).find((r) => r.name === 'razorpay')?.config).toEqual(before);
  });

  it('settlement days (BO4): optional, 0 to 7; a config saved without them gets the default of 1', async () => {
    const tooLong = await cms('POST', '/cms/payment-gateways/cashfree/config/validate', {
      config: { ...validConfig(), settlement: { delayDays: 8 } },
    });
    expect(tooLong.json().issues.map((i: { path: string }) => i.path)).toEqual(['settlement.delayDays']);

    // validConfig() has no settlement block, like every config saved before BO4.
    const saved = await cms('PUT', '/cms/payment-gateways/cashfree/config', { config: validConfig() });
    expect(saved.statusCode).toBe(200);
    expect((await gatewayRows()).find((r) => r.name === 'cashfree')?.config).toMatchObject({
      settlement: { delayDays: 1 },
    });

    const two = await cms('PUT', '/cms/payment-gateways/cashfree/config', {
      config: { ...validConfig(), settlement: { delayDays: 2 } },
    });
    expect(two.statusCode).toBe(200);
    expect((await gatewayRows()).find((r) => r.name === 'cashfree')?.config).toMatchObject({
      settlement: { delayDays: 2 },
    });
  });

  it('a saved config is enforced: amount limits on new top-ups and Cashfree payment methods', async () => {
    const save = await cms('PUT', '/cms/payment-gateways/cashfree/config', {
      config: validConfig({
        limits: { minAmountPaise: 10_000, maxAmountPaise: 200_000 },
        checkout: { paymentMethods: ['upi', 'cc'] },
      }),
    });
    expect(save.statusCode).toBe(200);

    const tooSmall = await startTopup(50); // ₹50 < ₹100
    expect(tooSmall.res.statusCode).toBe(422);
    expect(tooSmall.res.json().message).toMatch(/between ₹100\.00 and ₹2,000\.00/);
    expect(await topupsFor(app, tooSmall.userId)).toHaveLength(0);

    const ok = await startTopup(500);
    expect(ok.res.statusCode).toBe(201);
    expect(sentToCashfree?.order_meta.payment_methods).toBe('upi,cc');

    const audit = await dataSourceOf(app)
      .getRepository(CmsAuditLog)
      .findOneByOrFail({ action: 'payment_gateway.config_update', entityId: 'cashfree' });
    expect(audit.after).toMatchObject({ limits: { minAmountPaise: 10_000 } });
  });

  it('a change made elsewhere reaches this instance on its next reload', async () => {
    await dataSourceOf(app)
      .getRepository(PaymentGatewayEntity)
      .update({ name: PaymentGateway.CASHFREE }, { isActive: false });
    // Until the reload (every 15 s), this instance still uses what it loaded.
    expect((await startTopup()).res.statusCode).toBe(201);

    await app.get(PaymentGatewaySettingsService).refresh();
    expect((await startTopup()).res.statusCode).toBe(503);
  });

  it('a table that already held hand-made rows gets the missing gateways and a default; old config is not shown', async () => {
    const ds = dataSourceOf(app);
    await ds.query('DELETE FROM payment_gateways');
    // Before Phase C nothing wrote this table, so rows made by hand may carry anything, keys included.
    await ds.query(
      `INSERT INTO payment_gateways (name, "isActive", config) VALUES ('cashfree', true, '{"apiKey":"leaked"}')`,
    );
    await app.get(PaymentGatewaySettingsService).refresh();

    const rows = await gatewayRows();
    expect(rows.map((r) => r.name)).toEqual(['cashfree', 'demo', 'razorpay']);
    expect(rows.filter((r) => r.isDefault).map((r) => r.name)).toEqual([PaymentGateway.CASHFREE]);
    expect((await startTopup()).res.statusCode).toBe(201);

    const list = await cms('GET', '/cms/payment-gateways');
    const cashfree = list.json().items.find((g: { name: string }) => g.name === 'cashfree');
    expect(cashfree).toMatchObject({ configInvalid: true, config: {} });
    expect(list.body).not.toContain('leaked');
  });

  describe('recharge providers', () => {
    const START_BALANCE = 100_000;

    it('with the only provider off, a recharge is refused with a 503 before anything is held', async () => {
      expect((await cms('PATCH', '/cms/recharge-providers/DEMO', { isActive: false })).statusCode).toBe(200);

      const { userId, accessToken } = await loginAs(app);
      await seedBalance(app, userId, START_BALANCE);
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, 239),
      });

      expect(res.statusCode).toBe(503);
      expect(res.json().code).toBe(ErrorCodes.RECHARGES_UNAVAILABLE);
      expect(await readWallet(app, userId)).toMatchObject({ balance: START_BALANCE, heldBalance: 0 });
    });

    it('a pending recharge keeps polling the provider that took it after that provider is switched off', async () => {
      const { userId, accessToken } = await loginAs(app);
      await seedBalance(app, userId, START_BALANCE);
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543213',
        plan: await seededPlan(app, 239),
      });
      const { orderId } = res.json();
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);

      await cms('PATCH', '/cms/recharge-providers/DEMO', { isActive: false, priority: 5 });
      await makeDueForPoll(app, orderId);
      await app.get(ServiceOrderScheduler).pollPendingOrders();

      expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.SUCCESS);
      expect(await readWallet(app, userId)).toMatchObject({ balance: START_BALANCE - 23_900, heldBalance: 0 });

      const listed = (await cms('GET', '/cms/recharge-providers')).json().items[0];
      expect(listed).toMatchObject({
        code: 'DEMO',
        isActive: false,
        priority: 5,
        installed: true,
        takesNewOrders: false,
      });
    });

    it('unknown providers and unknown fields are refused', async () => {
      expect((await cms('PATCH', '/cms/recharge-providers/NOPE', { isActive: false })).statusCode).toBe(404);
      expect((await cms('PATCH', '/cms/recharge-providers/DEMO', { isActive: false, apiKey: 'x' })).statusCode).toBe(
        422,
      );
    });

    it('provider stats keep their counters after a success (they used to be deleted at once)', async () => {
      const stats = app.get(ProviderStatsService);
      await stats.redis.del('provider:stats:DEMO'); // earlier recharges in this run also count
      await stats.recordSuccess('DEMO');
      await stats.recordFailure('DEMO');
      expect(await stats.getStats('DEMO')).toMatchObject({ attempts: 2, successes: 1, successRate: 50 });
    });
  });
});
