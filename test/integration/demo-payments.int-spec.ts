import { PaymentWebhookEvent } from '@modules/database/entities/payment-webhook-event.entity';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { PaymentProviderFactory } from '@modules/payments/factories/payment-provider.factory';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { spawnSync } from 'child_process';
import { createHmac, randomUUID } from 'crypto';
import { resolve } from 'path';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import {
  clearRedisState,
  dataSourceOf,
  ledgerFor,
  readWallet,
  topupsFor,
  transactionsFor,
  truncateAllTables,
} from './support/db';

/**
 * M5: the demo payment gateway. Every outcome is driven through the API only: POST /wallet/topup-initiate, then
 * POST /demo/payments/:gatewayOrderId/complete, which signs a webhook and delivers it to the real
 * POST /webhook/demo route. Nothing is stubbed.
 */
describe('Demo payment gateway', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    process.env.PAYMENTS_DEFAULT_GATEWAY = 'demo'; // read at boot; apply-env resets it for the next spec file
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
    process.env.PAYMENTS_DEFAULT_GATEWAY = TEST_ENV.PAYMENTS_DEFAULT_GATEWAY;
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });

  async function startTopup(rupees = 500) {
    const user = await loginAs(app);
    const res = await app.inject({
      method: 'POST',
      url: '/wallet/topup-initiate',
      headers: authHeader(user.accessToken),
      payload: { amount: rupees, clientRequestId: randomUUID() },
    });
    expect(res.statusCode).toBe(201);
    return {
      ...user,
      order: res.json() as { gatewayOrderId: string; topupId: string; gateway: string; amount: number },
    };
  }

  function complete(accessToken: string, gatewayOrderId: string, body: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: `/demo/payments/${gatewayOrderId}/complete`,
      headers: authHeader(accessToken),
      payload: body,
    });
  }

  const topup = async (userId: string) => (await topupsFor(app, userId))[0];
  const webhookEvents = (gatewayOrderId: string) =>
    dataSourceOf(app).getRepository(PaymentWebhookEvent).countBy({ gatewayOrderId });

  it('creates a demo order in paise, with nothing credited yet', async () => {
    const { userId, order } = await startTopup(500);

    expect(order).toMatchObject({ gateway: 'demo', amount: 50_000 });
    expect(order.gatewayOrderId).toMatch(/^demo_/);
    expect(await topup(userId)).toMatchObject({
      gateway: PaymentGateway.DEMO,
      amount: 50_000,
      status: PaymentStatus.PENDING,
    });
    expect((await readWallet(app, userId)).balance).toBe(0);
  });

  it('success credits the wallet once, through the real webhook route', async () => {
    const { userId, accessToken, order } = await startTopup(500);

    const res = await complete(accessToken, order.gatewayOrderId, { outcome: 'success' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ deliveries: [201], topupStatus: PaymentStatus.SUCCESS });
    const wallet = await readWallet(app, userId);
    expect(wallet).toMatchObject({ balance: 50_000, heldBalance: 0 });
    const ledger = await ledgerFor(app, wallet.id);
    expect(ledger.map((e) => [e.type, e.amount])).toEqual([[LedgerEntryType.CREDIT, 50_000]]);
    const [txn] = await transactionsFor(app, userId);
    expect(txn).toMatchObject({ type: TransactionType.CREDIT, status: TransactionStatus.COMPLETED, amount: 50_000 });
  });

  it('a duplicate delivery (same event id) credits once and stores one event', async () => {
    const { userId, accessToken, order } = await startTopup(500);

    const res = await complete(accessToken, order.gatewayOrderId, { outcome: 'success', duplicate: true });

    expect(res.json().deliveries).toEqual([201, 201]); // the second is acknowledged, not reprocessed
    expect((await readWallet(app, userId)).balance).toBe(50_000);
    expect(await webhookEvents(order.gatewayOrderId)).toBe(1);

    // A fresh success event for an order that is already SUCCESS is ignored too.
    await complete(accessToken, order.gatewayOrderId, { outcome: 'success' });
    const wallet = await readWallet(app, userId);
    expect(wallet.balance).toBe(50_000);
    expect(await ledgerFor(app, wallet.id)).toHaveLength(1);
  });

  it('failed marks the top-up FAILED, records a FAILED transaction and credits nothing; a later success is still credited once (M10)', async () => {
    const { userId, accessToken, order } = await startTopup(500);

    const res = await complete(accessToken, order.gatewayOrderId, { outcome: 'failed' });

    expect(res.json()).toMatchObject({ topupStatus: PaymentStatus.FAILED });
    const wallet = await readWallet(app, userId);
    expect(wallet.balance).toBe(0);
    expect(await ledgerFor(app, wallet.id)).toHaveLength(0);
    const [txn] = await transactionsFor(app, userId);
    expect(txn).toMatchObject({ status: TransactionStatus.FAILED, amount: 50_000 });

    // A late success means the money was taken, so it is credited; the failed attempt keeps its own reference.
    await complete(accessToken, order.gatewayOrderId, { outcome: 'success' });
    const after = await readWallet(app, userId);
    expect(after.balance).toBe(50_000);
    expect(await ledgerFor(app, after.id)).toHaveLength(1);
    expect((await topup(userId)).status).toBe(PaymentStatus.SUCCESS);
  });

  it('pending leaves the top-up PENDING with no credit; a later success credits once', async () => {
    const { userId, accessToken, order } = await startTopup(500);

    const pending = await complete(accessToken, order.gatewayOrderId, { outcome: 'pending' });

    expect(pending.json()).toMatchObject({ deliveries: [201], topupStatus: PaymentStatus.PENDING });
    expect((await readWallet(app, userId)).balance).toBe(0);
    expect(await transactionsFor(app, userId)).toHaveLength(0);

    const success = await complete(accessToken, order.gatewayOrderId, { outcome: 'success' });
    expect(success.json().topupStatus).toBe(PaymentStatus.SUCCESS);
    expect((await readWallet(app, userId)).balance).toBe(50_000);
  });

  it('a tampered signature is rejected and changes nothing', async () => {
    const { userId, accessToken, order } = await startTopup(500);

    const res = await complete(accessToken, order.gatewayOrderId, { outcome: 'success', tamperSignature: true });

    const [code] = res.json().deliveries;
    expect(code).toBe(401);
    expect(res.json().topupStatus).toBe(PaymentStatus.PENDING);
    expect((await readWallet(app, userId)).balance).toBe(0);
    expect(await webhookEvents(order.gatewayOrderId)).toBe(0);
  });

  it('a delayed success answers 202 at once and credits when the webhook arrives', async () => {
    const { userId, accessToken, order } = await startTopup(500);

    const res = await complete(accessToken, order.gatewayOrderId, { outcome: 'success', delayMs: 300 });

    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ scheduledInMs: 300 });
    expect((await readWallet(app, userId)).balance).toBe(0);

    const deadline = Date.now() + 5_000;
    while ((await topup(userId)).status === PaymentStatus.PENDING && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    expect((await topup(userId)).status).toBe(PaymentStatus.SUCCESS);
    expect((await readWallet(app, userId)).balance).toBe(50_000);
  });

  it("another user cannot complete someone else's demo order (404, nothing changes)", async () => {
    const owner = await startTopup(500);
    const intruder = await loginAs(app);

    const res = await complete(intruder.accessToken, owner.order.gatewayOrderId, { outcome: 'success' });

    expect(res.statusCode).toBe(404);
    expect((await topup(owner.userId)).status).toBe(PaymentStatus.PENDING);
    expect((await readWallet(app, owner.userId)).balance).toBe(0);
  });

  it('requires authentication and a valid outcome', async () => {
    const { accessToken, order } = await startTopup(500);

    const anonymous = await app.inject({
      method: 'POST',
      url: `/demo/payments/${order.gatewayOrderId}/complete`,
      payload: { outcome: 'success' },
    });
    expect(anonymous.statusCode).toBe(401);

    const bad = await complete(accessToken, order.gatewayOrderId, { outcome: 'paid' });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    expect(bad.statusCode).toBeLessThan(500);
  });

  describe('POST /webhook/demo signed by hand (an external sender)', () => {
    function sendDemoWebhook(
      data: Record<string, unknown>,
      opts: { timestamp?: number; eventId?: string | null; signEventId?: string } = {},
    ) {
      const body = JSON.stringify({ event: 'payment.success', data: { status: 'success', ...data } });
      const timestamp = String(opts.timestamp ?? Date.now());
      const eventId = opts.eventId === undefined ? `evt_${Date.now()}_${Math.random()}` : opts.eventId;
      const signed = opts.signEventId ?? eventId ?? '';
      const signature = createHmac('sha256', TEST_ENV.DEMO_WEBHOOK_SECRET)
        .update(`${timestamp}.${signed}.${body}`)
        .digest('hex');
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'x-demo-signature': signature,
        'x-demo-timestamp': timestamp,
      };
      if (eventId !== null) headers['x-demo-event-id'] = eventId;
      return app.inject({ method: 'POST', url: '/webhook/demo', headers, payload: body });
    }

    it('accepts a correctly signed webhook (the documented signing scheme)', async () => {
      const { userId, order } = await startTopup(500);

      const res = await sendDemoWebhook({ orderId: order.gatewayOrderId, paymentId: 'pay_ext_1', amount: 50_000 });

      expect(res.statusCode).toBe(201);
      expect((await readWallet(app, userId)).balance).toBe(50_000);
    });

    it('rejects a stale timestamp (replay window) even with a valid signature', async () => {
      const { userId, order } = await startTopup(500);

      const res = await sendDemoWebhook(
        { orderId: order.gatewayOrderId, paymentId: 'pay_ext_2', amount: 50_000 },
        { timestamp: Date.now() - 10 * 60 * 1000 },
      );

      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect((await readWallet(app, userId)).balance).toBe(0);
    });

    it('rejects a missing event id, and an event id swapped after signing', async () => {
      const { userId, order } = await startTopup(500);
      const data = { orderId: order.gatewayOrderId, paymentId: 'pay_ext_4', amount: 50_000 };

      const missing = await sendDemoWebhook(data, { eventId: null });
      const swapped = await sendDemoWebhook(data, { eventId: 'evt_attacker', signEventId: 'evt_original' });

      expect(missing.statusCode).toBeGreaterThanOrEqual(400);
      expect(swapped.statusCode).toBeGreaterThanOrEqual(400);
      expect((await readWallet(app, userId)).balance).toBe(0);
      expect(await webhookEvents(order.gatewayOrderId)).toBe(0);
    });

    it('cannot settle an order created by another gateway', async () => {
      const { userId } = await loginAs(app);
      await dataSourceOf(app).getRepository(WalletTopups).save({
        referenceId: 'ref-cashfree-1',
        userId,
        gateway: PaymentGateway.CASHFREE,
        amount: 50_000,
        currency: 'INR',
        gatewayOrderId: 'cf_order_1',
        status: PaymentStatus.PENDING,
      });

      const res = await sendDemoWebhook({ orderId: 'cf_order_1', paymentId: 'pay_ext_3', amount: 50_000 });

      expect(res.statusCode).toBe(201); // acknowledged, deliberately ignored
      expect((await topup(userId)).status).toBe(PaymentStatus.PENDING);
      expect((await readWallet(app, userId)).balance).toBe(0);
    });
  });
});

describe('Demo payment gateway boot guards', () => {
  /** Boots the real app in a child process with the test env plus overrides; returns its BOOT_* line. */
  function bootWith(overrides: Record<string, string | undefined>): string {
    const root = resolve(__dirname, '../..');
    const env: Record<string, string> = { ...process.env, ...TEST_ENV } as Record<string, string>;
    // Only the guard under test may refuse: the dev-OTP guard would otherwise stop production boots first.
    env.OTP_DEV_BYPASS = 'false';
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
    const result = spawnSync(
      process.execPath,
      [
        '-r',
        'ts-node/register/transpile-only',
        '-r',
        'tsconfig-paths/register',
        'test/integration/support/boot-probe.ts',
      ],
      { cwd: root, env, encoding: 'utf8', timeout: 90_000 },
    );
    return (result.stdout.match(/BOOT_(OK|ERROR).*/) ?? [result.stderr || 'no output'])[0];
  }

  it('the real app refuses to boot with PAYMENTS_DEMO_ENABLED=true in production', () => {
    expect(bootWith({ NODE_ENV: 'production' })).toMatch(
      /BOOT_ERROR: PAYMENTS_DEMO_ENABLED=true is not allowed when NODE_ENV=production/,
    );
  }, 120_000);

  // An empty NODE_ENV, not a deleted one: a deleted variable would be filled from the developer's .env by dotenv.
  it('the real app refuses with an empty NODE_ENV', () => {
    expect(bootWith({ NODE_ENV: '' })).toMatch(/BOOT_ERROR: PAYMENTS_DEMO_ENABLED=true is not allowed when NODE_ENV=/);
  }, 120_000);

  describe('PaymentProviderFactory configuration checks', () => {
    const provider = (gateway: PaymentGateway) => ({ gateway }) as never;
    const monitoring = { warn: jest.fn(), info: jest.fn() } as never;
    function build(config: { demo?: boolean; secret?: string; defaultGateway?: string; env?: string }) {
      const raw = config.defaultGateway ?? 'cashfree';
      const payments = {
        enabledProviders: [PaymentGateway.CASHFREE],
        isDemoRequested: config.demo ?? true,
        demo: { enabled: config.demo ?? true, webhookSecret: config.secret ?? 'secret' },
        rawDefaultGateway: raw,
        defaultGateway: (Object.values(PaymentGateway) as string[]).includes(raw) ? raw : undefined,
      } as never;
      const env = config.env ?? 'test';
      const appConfig = { isProd: env === 'production', env } as never;
      return new PaymentProviderFactory(
        provider(PaymentGateway.RAZORPAY),
        provider(PaymentGateway.CASHFREE),
        provider(PaymentGateway.DEMO),
        payments,
        appConfig,
        monitoring,
        { useSeed: jest.fn(), defaultName: () => undefined, get: () => undefined } as never,
      );
    }

    it.each(['production', 'prod', 'staging', 'live', ''])('refuses the demo gateway when NODE_ENV=%p', (env) => {
      expect(() => build({ env })).toThrow(/PAYMENTS_DEMO_ENABLED=true is not allowed/);
    });

    it('allows the demo gateway in development and test', () => {
      expect(build({ env: 'development' }).isAvailable(PaymentGateway.DEMO)).toBe(true);
      expect(build({ env: 'test' }).isAvailable(PaymentGateway.DEMO)).toBe(true);
    });

    it('refuses PAYMENTS_DEFAULT_GATEWAY=demo when the demo gateway is not enabled', () => {
      expect(() => build({ demo: false, defaultGateway: 'demo' })).toThrow(/requires PAYMENTS_DEMO_ENABLED=true/);
    });

    it('refuses the demo gateway without DEMO_WEBHOOK_SECRET', () => {
      expect(() => build({ secret: '' })).toThrow(/requires DEMO_WEBHOOK_SECRET/);
    });

    it('refuses an unknown PAYMENTS_DEFAULT_GATEWAY', () => {
      expect(() => build({ defaultGateway: 'paypal' })).toThrow(/PAYMENTS_DEFAULT_GATEWAY="paypal"/);
    });

    it('does not load the demo gateway unless requested, and production is fine then', () => {
      const factory = build({ demo: false, env: 'production' });
      expect(factory.isAvailable(PaymentGateway.DEMO)).toBe(false);
      expect(factory.availableGateways()).toEqual([PaymentGateway.CASHFREE]);
    });

    it('explains why an unloaded gateway cannot run, for the CMS (Phase C)', () => {
      const factory = build({ demo: false, env: 'production' });
      expect(factory.unavailableReason(PaymentGateway.DEMO)).toMatch(
        /PAYMENTS_DEMO_ENABLED=true and NODE_ENV=development or test/,
      );
      expect(factory.unavailableReason(PaymentGateway.RAZORPAY)).toBe('No razorpay credentials in env');
      expect(factory.unavailableReason(PaymentGateway.CASHFREE)).toBeUndefined();
    });
  });
});
