import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { CashfreeProvider } from '@modules/payments/providers/cashfree.provider';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PaymentStatus } from '@shared/enums/payment.enum';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { createHmac, randomUUID } from 'crypto';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { clearRedisState, dataSourceOf, ledgerFor, readWallet, transactionsFor, truncateAllTables } from './support/db';
import { initiateRecharge, seededPlan, waitForOrder } from './support/recharge';

/**
 * M4: money units end to end. Top-up input is rupees; wallet_topups, wallet, ledger and transactions are
 * paise; Cashfree is sent rupees inside its adapter only. Runs the real top-up route and the real signed
 * webhook route; only the Cashfree SDK's outbound HTTP call is stubbed.
 */
describe('Money units: top-up and recharge', () => {
  let app: NestFastifyApplication;
  /** What the adapter sent to Cashfree's create-order API in the last call. */
  let sentToCashfree: { order_amount: number; order_id: string } | undefined;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
    sentToCashfree = undefined;
    const client = (app.get(CashfreeProvider) as unknown as { client: { PGCreateOrder: (req: unknown) => unknown } })
      .client;
    jest.spyOn(client, 'PGCreateOrder').mockImplementation(async (req) => {
      sentToCashfree = req as typeof sentToCashfree;
      return {
        data: { order_id: sentToCashfree.order_id, order_currency: 'INR', payment_session_id: 'session_test' },
      };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function initiateTopup(accessToken: string, amount: number | string) {
    return app.inject({
      method: 'POST',
      url: '/wallet/topup-initiate',
      headers: authHeader(accessToken),
      payload: { amount, clientRequestId: randomUUID() },
    });
  }

  /** Delivers a Cashfree webhook exactly as Cashfree does: rupee amount, HMAC-SHA256(timestamp + body). */
  function deliverCashfreeWebhook(input: { gatewayOrderId: string; amountRupees: number; type?: string }) {
    const body = JSON.stringify({
      type: input.type ?? 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: { order_id: input.gatewayOrderId },
        payment: { cf_payment_id: 987654321, payment_amount: input.amountRupees },
      },
    });
    const timestamp = String(Date.now());
    const signature = createHmac('sha256', TEST_ENV.CASHFREE_SECRET_KEY)
      .update(timestamp + body)
      .digest('base64');
    return app.inject({
      method: 'POST',
      url: '/webhook/cashfree',
      headers: {
        'content-type': 'application/json',
        'x-webhook-signature': signature,
        'x-webhook-timestamp': timestamp,
      },
      payload: body,
    });
  }

  async function topupFor(userId: string): Promise<WalletTopups> {
    return dataSourceOf(app).getRepository(WalletTopups).findOneByOrFail({ userId });
  }

  it('₹500 top-up: Cashfree is asked for ₹500, the order stores 50000 paise, the webhook credits 50000 paise', async () => {
    const { userId, accessToken } = await loginAs(app);

    const res = await initiateTopup(accessToken, 500);

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ amount: 50_000, gateway: 'cashfree', paymentSessionId: 'session_test' });
    expect(sentToCashfree?.order_amount).toBe(500); // rupees, only inside the adapter
    const topup = await topupFor(userId);
    expect(topup).toMatchObject({ amount: 50_000, status: PaymentStatus.PENDING });

    const hook = await deliverCashfreeWebhook({ gatewayOrderId: topup.gatewayOrderId, amountRupees: 500 });
    expect(hook.statusCode).toBeLessThan(300);

    const wallet = await readWallet(app, userId);
    expect(wallet).toMatchObject({ balance: 50_000, heldBalance: 0 });
    expect((await topupFor(userId)).status).toBe(PaymentStatus.SUCCESS);

    const [credit] = await ledgerFor(app, wallet.id);
    expect(credit).toMatchObject({ type: LedgerEntryType.CREDIT, amount: 50_000 });
    const [txn] = await transactionsFor(app, userId);
    expect(txn).toMatchObject({ type: TransactionType.CREDIT, status: TransactionStatus.COMPLETED, amount: 50_000 });

    const balance = await app.inject({ method: 'GET', url: '/wallet/balance', headers: authHeader(accessToken) });
    expect(balance.json()).toMatchObject({ totalBalance: 50_000, availableBalance: 50_000 }); // paise contract
  });

  it('a redelivered webhook does not credit twice', async () => {
    const { userId, accessToken } = await loginAs(app);
    await initiateTopup(accessToken, 500);
    const { gatewayOrderId } = await topupFor(userId);

    await deliverCashfreeWebhook({ gatewayOrderId, amountRupees: 500 });
    await deliverCashfreeWebhook({ gatewayOrderId, amountRupees: 500 });

    expect((await readWallet(app, userId)).balance).toBe(50_000);
    expect(await ledgerFor(app, (await readWallet(app, userId)).id)).toHaveLength(1);
  });

  it('₹500 top-up then a ₹239 recharge leaves 26100 paise (₹261.00)', async () => {
    const { userId, accessToken } = await loginAs(app);
    await initiateTopup(accessToken, 500);
    await deliverCashfreeWebhook({ gatewayOrderId: (await topupFor(userId)).gatewayOrderId, amountRupees: 500 });

    const plan = await seededPlan(app, 239);
    const res = await initiateRecharge(app, accessToken, { mobileNumber: '9876543211', plan }); // …1 = success
    expect(res.statusCode).toBe(201);
    await waitForOrder(app, res.json().orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);

    const wallet = await readWallet(app, userId);
    expect(wallet).toMatchObject({ balance: 26_100, heldBalance: 0 });
    expect((await ledgerFor(app, wallet.id)).map((e) => [e.type, e.amount])).toEqual([
      [LedgerEntryType.CREDIT, 50_000],
      [LedgerEntryType.RESERVE, 23_900],
      [LedgerEntryType.CONFIRM, 23_900],
    ]);
  });

  it('accepts paise in rupee input (₹100.50 → 10050 paise) and sends Cashfree 100.5', async () => {
    const { userId, accessToken } = await loginAs(app);

    const res = await initiateTopup(accessToken, '100.50');

    expect(res.statusCode).toBe(201);
    expect(res.json().amount).toBe(10_050);
    expect(sentToCashfree?.order_amount).toBe(100.5);
    expect((await topupFor(userId)).amount).toBe(10_050);
  });

  it.each([
    ['more than 2 decimals', 100.555],
    ['below ₹1', 0.5],
    ['above ₹50,000', 50_000.01],
    ['zero', 0],
    ['negative', -10],
    ['non-numeric', 'abc'],
  ])('rejects %s without creating a gateway order', async (_label, amount) => {
    const { userId, accessToken } = await loginAs(app);

    const res = await initiateTopup(accessToken, amount);

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(sentToCashfree).toBeUndefined();
    expect(await dataSourceOf(app).getRepository(WalletTopups).countBy({ userId })).toBe(0);
  });
});
