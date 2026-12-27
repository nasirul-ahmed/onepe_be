import { Transaction } from '@modules/database/entities/transaction.entity';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { GatewayOrderError } from '@modules/payments/interfaces/payment-provider.interface';
import { CashfreeProvider } from '@modules/payments/providers/cashfree.provider';
import { DemoPaymentProvider } from '@modules/payments/providers/demo.provider';
import { RazorpayProvider } from '@modules/payments/providers/razorpay.provider';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CashfreeWebhookEvent } from '@shared/enums/cashfree.enum';
import { PaymentStatus } from '@shared/enums/payment.enum';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { WalletStatus } from '@shared/enums/wallet.enum';
import { createHmac, randomUUID } from 'crypto';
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
 * M10: top-up webhook settlement rules (docs/m10-webhook-hardening.md). Webhooks are hand-signed and sent to the real
 * POST /webhook/demo route, so signature check, event dedupe, the conditional status moves and the wallet credit all
 * run for real against Postgres.
 */
describe('Top-up webhook hardening (M10)', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    process.env.PAYMENTS_DEFAULT_GATEWAY = 'demo';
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

  afterEach(() => jest.restoreAllMocks());

  async function startTopup(rupees = 500) {
    const user = await loginAs(app);
    const res = await app.inject({
      method: 'POST',
      url: '/wallet/topup-initiate',
      headers: authHeader(user.accessToken),
      payload: { amount: rupees, clientRequestId: randomUUID() },
    });
    expect(res.statusCode).toBe(201);
    return { ...user, order: res.json() as { gatewayOrderId: string; topupId: string } };
  }

  let seq = 0;
  /** A correctly signed event with a new event id each call. */
  function webhook(
    orderId: string,
    status: string,
    opts: { amount?: number; paymentId?: string; rawBody?: string; eventId?: string } = {},
  ) {
    const body =
      opts.rawBody ??
      JSON.stringify({
        event: `payment.${status}`,
        data: { orderId, paymentId: opts.paymentId ?? `pay_${++seq}`, amount: opts.amount ?? 50_000, status },
      });
    const timestamp = String(Date.now());
    const eventId = opts.eventId ?? `evt_m10_${Date.now()}_${++seq}`;
    const signature = createHmac('sha256', TEST_ENV.DEMO_WEBHOOK_SECRET)
      .update(`${timestamp}.${eventId}.${body}`)
      .digest('hex');
    return app.inject({
      method: 'POST',
      url: '/webhook/demo',
      headers: {
        'content-type': 'application/json',
        'x-demo-signature': signature,
        'x-demo-timestamp': timestamp,
        'x-demo-event-id': eventId,
      },
      payload: body,
    });
  }

  /** Same event id and body on every call: what a gateway redelivery looks like. */
  const webhookWithId = (orderId: string, status: string, eventId: string) =>
    webhook(orderId, status, { eventId, paymentId: `pay_${eventId}` });

  const topup = async (userId: string) => (await topupsFor(app, userId))[0];

  async function expectCreditedOnce(userId: string) {
    const wallet = await readWallet(app, userId);
    expect(wallet).toMatchObject({ balance: 50_000, heldBalance: 0 });
    const ledger = await ledgerFor(app, wallet.id);
    expect(ledger.map((e) => [e.type, e.amount])).toEqual([[LedgerEntryType.CREDIT, 50_000]]);
  }

  it('failed then success: credited once, and the failed attempt stays as its own FAILED row', async () => {
    const { userId, order } = await startTopup();

    expect((await webhook(order.gatewayOrderId, 'failed')).statusCode).toBe(201);
    expect((await topup(userId)).status).toBe(PaymentStatus.FAILED);

    expect((await webhook(order.gatewayOrderId, 'success')).statusCode).toBe(201);
    expect((await webhook(order.gatewayOrderId, 'success')).statusCode).toBe(201); // a second success event

    expect((await topup(userId)).status).toBe(PaymentStatus.SUCCESS);
    await expectCreditedOnce(userId);
    const txns = await transactionsFor(app, userId);
    expect(txns.map((t) => [t.status, t.reference]).sort()).toEqual(
      [
        [TransactionStatus.COMPLETED, order.topupId],
        [TransactionStatus.FAILED, `${order.topupId}:failed`],
      ].sort(),
    );
  });

  it('success then failed: the failure changes nothing', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'success');
    expect((await webhook(order.gatewayOrderId, 'failed')).statusCode).toBe(201);

    expect((await topup(userId)).status).toBe(PaymentStatus.SUCCESS);
    await expectCreditedOnce(userId);
    expect((await transactionsFor(app, userId)).map((t) => t.status)).toEqual([TransactionStatus.COMPLETED]);
  });

  it('a pending event after a failure changes nothing', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'failed');
    await webhook(order.gatewayOrderId, 'pending');

    expect((await topup(userId)).status).toBe(PaymentStatus.FAILED);
    expect(await transactionsFor(app, userId)).toHaveLength(1);
  });

  it('a paid amount that differs from the order is not credited and is flagged for review', async () => {
    const { userId, order } = await startTopup();

    const res = await webhook(order.gatewayOrderId, 'success', { amount: 100 });

    expect(res.statusCode).toBe(201); // acknowledged: a redelivery cannot fix it, a person must
    const row = await topup(userId);
    expect(row.status).toBe(PaymentStatus.PENDING);
    expect(row.reviewReason).toMatch(/differs from the order amount/);
    expect((await readWallet(app, userId)).balance).toBe(0);
  });

  it('success and failed racing with the Redis lock off: Postgres alone ends SUCCESS with one credit', async () => {
    // The per-order Redlock normally serialises deliveries. Turning it off proves the conditional status moves and
    // the ledger key hold on their own (a lost or expired Redis lock must not be able to double-credit).
    const redlock = app.get(RedlockClient);
    jest.spyOn(redlock, 'lock').mockResolvedValue(undefined as never);
    jest.spyOn(redlock, 'unlock').mockResolvedValue(undefined);

    for (let round = 0; round < 5; round++) {
      // A fresh user and order each round; no truncate here, it would race the notification worker.
      const { userId, order } = await startTopup();

      const codes = await Promise.all([
        webhook(order.gatewayOrderId, 'success'),
        webhook(order.gatewayOrderId, 'failed'),
        webhook(order.gatewayOrderId, 'success'),
      ]);

      expect(codes.map((r) => r.statusCode)).toEqual([201, 201, 201]);
      expect((await topup(userId)).status).toBe(PaymentStatus.SUCCESS);
      await expectCreditedOnce(userId);
    }
  });

  it('concurrent deliveries with the lock on: losers get a retryable 5xx, and the retry settles correctly', async () => {
    const { userId, order } = await startTopup();
    const send = (status: string, eventId: string) => webhookWithId(order.gatewayOrderId, status, eventId);

    const first = await Promise.all([send('failed', 'evt_race_f'), send('success', 'evt_race_s')]);
    expect(first.every((r) => r.statusCode === 201 || r.statusCode >= 500)).toBe(true);

    // The gateway redelivers anything that was not 2xx, with the same event id.
    const retried = await Promise.all([send('failed', 'evt_race_f'), send('success', 'evt_race_s')]);
    expect(retried.map((r) => r.statusCode)).toEqual([201, 201]);

    expect((await topup(userId)).status).toBe(PaymentStatus.SUCCESS);
    await expectCreditedOnce(userId);
  });

  it('a refund before any credit closes the top-up as REFUNDED and credits nothing', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'refunded');

    expect((await topup(userId)).status).toBe(PaymentStatus.REFUNDED);
    expect((await readWallet(app, userId)).balance).toBe(0);
    const [txn] = await transactionsFor(app, userId);
    expect(txn).toMatchObject({ status: TransactionStatus.FAILED, reference: `${order.topupId}:failed` });
  });

  it('a refund after a failure moves FAILED to REFUNDED without a second failed row', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'failed');
    await webhook(order.gatewayOrderId, 'refunded');

    expect((await topup(userId)).status).toBe(PaymentStatus.REFUNDED);
    expect(await transactionsFor(app, userId)).toHaveLength(1);
  });

  it('a refund after the wallet was credited changes nothing and is flagged for review', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'success', { paymentId: 'pay_A' });
    await webhook(order.gatewayOrderId, 'refunded', { paymentId: 'pay_A' });

    const row = await topup(userId);
    expect(row.status).toBe(PaymentStatus.SUCCESS);
    expect(row.reviewReason).toMatch(/after the wallet was credited/);
    await expectCreditedOnce(userId);
  });

  it('a bad signature is 401 and a signed but malformed payload is 422; neither changes anything', async () => {
    const { userId, order } = await startTopup();

    const unsigned = await app.inject({
      method: 'POST',
      url: '/webhook/demo',
      headers: {
        'content-type': 'application/json',
        'x-demo-signature': 'not-a-signature',
        'x-demo-timestamp': String(Date.now()),
        'x-demo-event-id': 'evt_bad',
      },
      payload: JSON.stringify({ event: 'payment.success', data: {} }),
    });
    const malformed = await webhook(order.gatewayOrderId, 'success', {
      rawBody: JSON.stringify({ event: 'payment.success', data: { orderId: order.gatewayOrderId } }),
    });
    const unknownStatus = await webhook(order.gatewayOrderId, 'toString');

    expect(unsigned.statusCode).toBe(401);
    expect(malformed.statusCode).toBe(422); // NotValidClientError, the codebase's validation status
    expect(unknownStatus.statusCode).toBe(422);
    expect((await topup(userId)).status).toBe(PaymentStatus.PENDING);
    expect((await readWallet(app, userId)).balance).toBe(0);
  });

  it('a refund racing a success with the lock off is never lost: credited and flagged, or refunded and not credited', async () => {
    const redlock = app.get(RedlockClient);
    jest.spyOn(redlock, 'lock').mockResolvedValue(undefined as never);
    jest.spyOn(redlock, 'unlock').mockResolvedValue(undefined);

    for (let round = 0; round < 5; round++) {
      const { userId, order } = await startTopup();

      await Promise.all([
        webhook(order.gatewayOrderId, 'success', { paymentId: `pay_r${round}` }),
        webhook(order.gatewayOrderId, 'refunded', { paymentId: `pay_r${round}` }),
      ]);

      const row = await topup(userId);
      const wallet = await readWallet(app, userId);
      if (row.status === PaymentStatus.SUCCESS) {
        expect(wallet.balance).toBe(50_000);
        expect(row.reviewReason).toMatch(/after the wallet was credited/);
      } else {
        expect(row.status).toBe(PaymentStatus.REFUNDED);
        expect(wallet.balance).toBe(0);
      }
    }
  });

  it('a wrong amount then the right amount: credited once, and the earlier flag is kept', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'success', { amount: 100 });
    await webhook(order.gatewayOrderId, 'success');

    const row = await topup(userId);
    expect(row.status).toBe(PaymentStatus.SUCCESS);
    expect(row.reviewReason).toMatch(/differs from the order amount/);
    await expectCreditedOnce(userId);
  });

  it('a different payment succeeding on a settled top-up is flagged, not credited; reasons are appended', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'success', { paymentId: 'pay_first' });
    await webhook(order.gatewayOrderId, 'success', { paymentId: 'pay_first' }); // a redelivery: no flag
    expect((await topup(userId)).reviewReason).toBeNull();

    await webhook(order.gatewayOrderId, 'success', { paymentId: 'pay_second' });
    await webhook(order.gatewayOrderId, 'refunded', { paymentId: 'pay_first' });

    const row = await topup(userId);
    expect(row.reviewReason).toMatch(/Another payment \(pay_second\).*\| Refunded at the gateway/);
    await expectCreditedOnce(userId);
  });

  it('a refund of the uncredited second payment never asks for the credit to be reversed', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'success', { paymentId: 'pay_first' });
    await webhook(order.gatewayOrderId, 'success', { paymentId: 'pay_second' });
    await webhook(order.gatewayOrderId, 'refunded', { paymentId: 'pay_second' });
    await webhook(order.gatewayOrderId, 'refunded', { paymentId: 'pay_second' }); // a repeat adds nothing

    const reason = (await topup(userId)).reviewReason ?? '';
    expect(reason).toMatch(/Refund of uncredited payment pay_second — no wallet action/);
    expect(reason).not.toMatch(/reverse manually/);
    expect(reason.split('Refund of uncredited')).toHaveLength(2);
    await expectCreditedOnce(userId);
  });

  it('a partial refund on a top-up that was never credited is flagged, not closed', async () => {
    const { userId, order } = await startTopup();

    await webhook(order.gatewayOrderId, 'refunded', { amount: 10_000 });

    const row = await topup(userId);
    expect(row.status).toBe(PaymentStatus.PENDING);
    expect(row.reviewReason).toMatch(/Partial refund of 10000 paise/);

    await webhook(order.gatewayOrderId, 'success'); // the late capture is still credited
    await expectCreditedOnce(userId);
  });

  it('a payment for a wallet that is not active is acknowledged and flagged, and credited nothing', async () => {
    const { userId, order } = await startTopup();
    await dataSourceOf(app).getRepository(Wallet).update({ userId }, { status: WalletStatus.SUSPENDED });

    const res = await webhook(order.gatewayOrderId, 'success');

    expect(res.statusCode).toBe(201); // no retry can fix it; a person must
    const row = await topup(userId);
    expect(row.status).toBe(PaymentStatus.PENDING);
    expect(row.reviewReason).toMatch(/wallet is missing or not active/);
    expect((await readWallet(app, userId)).balance).toBe(0);
  });

  it('a failed-attempt row written before M10 (reference = top-up id) does not block the later credit', async () => {
    const { userId, order } = await startTopup();
    const ds = dataSourceOf(app);
    const wallet = await readWallet(app, userId);
    await ds.getRepository(WalletTopups).update({ id: order.topupId }, { status: PaymentStatus.FAILED });
    await ds.getRepository(Transaction).save({
      userId,
      walletId: wallet.id,
      amount: 50_000,
      type: TransactionType.CREDIT,
      status: TransactionStatus.FAILED,
      description: 'Payment failed via demo',
      reference: order.topupId, // the old format
      provider: 'demo',
      completedAt: new Date(),
    });

    await webhook(order.gatewayOrderId, 'success');

    await expectCreditedOnce(userId);
    const refs = (await transactionsFor(app, userId)).map((t) => [t.status, t.reference]).sort();
    expect(refs).toEqual(
      [
        [TransactionStatus.COMPLETED, order.topupId],
        [TransactionStatus.FAILED, `${order.topupId}:failed`],
      ].sort(),
    );
  });

  it('a gateway that refuses the order leaves the top-up row FAILED with a reason, not missing', async () => {
    jest
      .spyOn(app.get(DemoPaymentProvider), 'createOrder')
      .mockRejectedValueOnce(new GatewayOrderError('refused', true));
    const user = await loginAs(app);

    const res = await app.inject({
      method: 'POST',
      url: '/wallet/topup-initiate',
      headers: authHeader(user.accessToken),
      payload: { amount: 500, clientRequestId: randomUUID() },
    });

    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    const row = await topup(user.userId);
    // FAILED with the cause recorded, but not a review item: nothing was paid, nobody needs to act.
    expect(row).toMatchObject({ status: PaymentStatus.FAILED, reviewReason: null });
    expect(row.gatewayResponse).toEqual({ error: 'Gateway order creation failed' });
    expect((await readWallet(app, user.userId)).balance).toBe(0);
  });
});

describe('Gateway webhook mapping (M10)', () => {
  const monitoring = { warn: jest.fn(), info: jest.fn(), error: jest.fn() } as never;
  const razorpay = () => new RazorpayProvider({} as never, monitoring);
  const cashfree = () =>
    new CashfreeProvider(
      {} as never,
      { getEnvironment: () => 'SANDBOX', cashfree: { appId: 'app', secretKey: 'secret' } } as never,
      monitoring,
    );

  it.each([
    ['captured', PaymentStatus.SUCCESS],
    ['failed', PaymentStatus.FAILED],
    ['authorized', PaymentStatus.PENDING], // can still be captured or auto-refunded
    ['created', PaymentStatus.PENDING],
    ['something_new', PaymentStatus.PENDING],
  ])('Razorpay payment %s → %s', (status, expected) => {
    const payload = {
      event: `payment.${status}`,
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 50_000, status } } },
    };

    expect(razorpay().processWebhook(payload)).toMatchObject({ status: expected, amount: 50_000 });
  });

  // Shape from razorpay.com/docs/webhooks/payloads/refunds: refund and payment entities, order_id only on the payment.
  const razorpayRefund = (event: string) => ({
    event,
    contains: ['refund', 'payment'],
    payload: {
      refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 20_000, status: 'processed' } },
      payment: {
        entity: { id: 'pay_1', order_id: 'order_1', amount: 50_000, status: 'captured', amount_refunded: 20_000 },
      },
    },
  });

  it('Razorpay refund.processed (partial: payment still captured) → REFUNDED for the payment order', () => {
    expect(razorpay().processWebhook(razorpayRefund('refund.processed'))).toEqual({
      gatewayPaymentId: 'pay_1',
      gatewayOrderId: 'order_1',
      amount: 20_000,
      status: PaymentStatus.REFUNDED,
    });
  });

  it('Razorpay refund.created / refund.failed → no change; events without a payment or order are not handled', () => {
    for (const event of ['refund.created', 'refund.speed_changed', 'refund.failed']) {
      expect(razorpay().processWebhook(razorpayRefund(event))).toMatchObject({ status: PaymentStatus.PENDING });
    }
    const linkPayment = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_9', amount: 1 } } } };
    expect(razorpay().processWebhook(linkPayment)).toBeNull();
    expect(razorpay().processWebhook({ event: 'settlement.processed', payload: { settlement: {} } })).toBeNull();
  });

  it.each([
    [CashfreeWebhookEvent.PAYMENT_SUCCESS, PaymentStatus.SUCCESS],
    [CashfreeWebhookEvent.PAYMENT_FAILED, PaymentStatus.FAILED],
    [CashfreeWebhookEvent.PAYMENT_USER_DROPPED, PaymentStatus.PENDING], // the user can still pay the same order
    ['SOME_FUTURE_WEBHOOK', PaymentStatus.PENDING],
  ])('Cashfree %s → %s', (type, expected) => {
    const payload = {
      type,
      data: { payment: { cf_payment_id: 1, payment_amount: 500 }, order: { order_id: 'ref-1' } },
    };

    expect(cashfree().processWebhook(payload)).toMatchObject({ status: expected, amount: 50_000 });
  });

  // Shapes from cashfree.com/docs/api-reference/payments/latest/refunds/webhooks: data.refund / data.auto_refund.
  it.each([
    [CashfreeWebhookEvent.REFUND_STATUS, 'refund', 'SUCCESS', PaymentStatus.REFUNDED],
    [CashfreeWebhookEvent.REFUND_STATUS, 'refund', 'CANCELLED', PaymentStatus.PENDING],
    [CashfreeWebhookEvent.AUTO_REFUND_STATUS, 'auto_refund', 'SUCCESS', PaymentStatus.REFUNDED],
  ])('Cashfree %s (data.%s, %s) → %s', (type, key, refundStatus, expected) => {
    const payload = {
      type,
      data: {
        [key]: { cf_payment_id: 5114915, order_id: 'ref-1', refund_amount: 200, refund_status: refundStatus },
      },
    };

    expect(cashfree().processWebhook(payload)).toEqual({
      gatewayPaymentId: '5114915',
      gatewayOrderId: 'ref-1',
      amount: 20_000,
      status: expected,
    });
  });

  it('Cashfree charges webhook (no data.payment) is not handled', () => {
    const payload = { type: 'PAYMENT_CHARGES_WEBHOOK', data: { charges_details: {}, order: { order_id: 'ref-1' } } };
    expect(cashfree().processWebhook(payload)).toBeNull();
  });
});
