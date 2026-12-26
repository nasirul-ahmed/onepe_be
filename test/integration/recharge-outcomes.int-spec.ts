import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { MAX_RETRIES } from '@modules/database/repositories/service-order.repository';
import { ProviderStatus } from '@modules/provider/interfaces/provider.interface';
import { DemoProvider } from '@modules/provider/providers/demo.provider';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { TransactionStatus } from '@shared/enums/transaction.enum';
import { createTestApp } from './support/app';
import { loginAs } from './support/auth';
import { clearRedisState, ledgerFor, readWallet, transactionsFor, truncateAllTables } from './support/db';
import {
  ageOrder,
  initiateRecharge,
  makeDueForPoll,
  readOrder,
  seedBalance,
  seededPlan,
  waitForOrder,
} from './support/recharge';

const START_BALANCE = 100_000; // paise = ₹1000
const PLAN_RUPEES = 239;
const PLAN_PAISE = 23_900;

/**
 * M3: every recharge outcome reaches the right end state, with the wallet hold confirmed (debit) or
 * released, and an unknown outcome keeps the funds held. Demo outcomes are chosen by the number's last
 * digit (DemoProvider): 1 success, 2 failed, 3 pending→success, 4 pending→failed, 5 provider error.
 */
describe('Mobile recharge outcomes (demo provider)', () => {
  let app: NestFastifyApplication;
  let scheduler: ServiceOrderScheduler;

  beforeAll(async () => {
    app = await createTestApp();
    scheduler = app.get(ServiceOrderScheduler);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Logs in a fresh user with ₹1000, starts a ₹239 recharge to `mobileNumber`, returns ids. */
  async function startRecharge(mobileNumber: string) {
    const { userId, accessToken } = await loginAs(app);
    await seedBalance(app, userId, START_BALANCE);
    const plan = await seededPlan(app, PLAN_RUPEES);

    const res = await initiateRecharge(app, accessToken, { mobileNumber, plan });
    expect(res.statusCode).toBe(201);
    const { orderId } = res.json() as { orderId: string };
    return { userId, orderId };
  }

  async function expectHeld(userId: string) {
    const wallet = await readWallet(app, userId);
    expect(wallet.balance).toBe(START_BALANCE);
    expect(wallet.heldBalance).toBe(PLAN_PAISE);
    const [txn] = await transactionsFor(app, userId);
    expect(txn.status).toBe(TransactionStatus.PROCESSING);
    expect((await ledgerFor(app, wallet.id)).map((e) => e.type)).toEqual([LedgerEntryType.RESERVE]);
  }

  async function expectDebited(userId: string) {
    const wallet = await readWallet(app, userId);
    expect(wallet.balance).toBe(START_BALANCE - PLAN_PAISE);
    expect(wallet.heldBalance).toBe(0);
    const [txn] = await transactionsFor(app, userId);
    expect(txn.status).toBe(TransactionStatus.COMPLETED);
    expect(Number(txn.amount)).toBe(PLAN_PAISE);
    expect((await ledgerFor(app, wallet.id)).map((e) => e.type)).toEqual([
      LedgerEntryType.RESERVE,
      LedgerEntryType.CONFIRM,
    ]);
  }

  async function expectReleased(userId: string) {
    const wallet = await readWallet(app, userId);
    expect(wallet.balance).toBe(START_BALANCE);
    expect(wallet.heldBalance).toBe(0);
    const [txn] = await transactionsFor(app, userId);
    expect(txn.status).toBe(TransactionStatus.FAILED);
    expect((await ledgerFor(app, wallet.id)).map((e) => e.type)).toEqual([
      LedgerEntryType.RESERVE,
      LedgerEntryType.RELEASE,
    ]);
  }

  it('…1 success: the hold is confirmed and the balance debited once', async () => {
    const { userId, orderId } = await startRecharge('9876543211');

    const order = await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);

    expect(order.providerReferenceId).toMatch(/^DEMO_/);
    expect(order.completedAt).toBeTruthy();
    expect(Number(order.amount)).toBe(PLAN_RUPEES); // service orders are rupees; the wallet is paise
    await expectDebited(userId);
  });

  it('…2 failed: the hold is released and the balance is unchanged', async () => {
    const { userId, orderId } = await startRecharge('9876543212');

    const order = await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.FAILED);

    expect(order.failureReason).toBe('Demo: operator rejected the recharge');
    await expectReleased(userId);
  });

  it('…3 pending: funds stay held until the poller sees success, then the hold is confirmed', async () => {
    const { userId, orderId } = await startRecharge('9876543213');

    const pending = await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    expect(pending.providerReferenceId).toMatch(/^DEMO_PEND_/);
    expect(pending.retryCount).toBe(1);
    expect(pending.failureReason).toBeTruthy(); // "awaiting operator confirmation"
    await expectHeld(userId);

    // Not due yet (15 s backoff): the poller must leave it alone.
    await scheduler.pollPendingOrders();
    expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.PENDING);

    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders();

    const done = await readOrder(app, orderId);
    expect(done.status).toBe(ServiceOrderStatus.SUCCESS);
    expect(done.failureReason).toBeNull(); // M12.18: no stale pending message on a succeeded order
    await expectDebited(userId);
  });

  it('…4 pending: the poller sees the failure and releases the hold', async () => {
    const { userId, orderId } = await startRecharge('9876543214');

    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    await expectHeld(userId);

    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders();

    const order = await readOrder(app, orderId);
    expect(order.status).toBe(ServiceOrderStatus.FAILED);
    expect(order.failureReason).toBe('Demo: operator declined after pending');
    await expectReleased(userId);
  });

  it('…5 provider error with no reference: the order is parked and the funds stay held', async () => {
    const { userId, orderId } = await startRecharge('9876543215');

    const pending = await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    expect(pending.providerReferenceId).toBeNull();
    expect(pending.failureReason).toBe('Provider call failed');

    // Without a reference there is nothing to poll: the order is left as it is.
    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders();
    expect((await readOrder(app, orderId)).retryCount).toBe(1);

    // Past the expiry window the outcome is still unknown: park it for manual verification, never release.
    await ageOrder(app, orderId);
    await scheduler.expireStaleOrders();

    const parked = await readOrder(app, orderId);
    expect(parked.status).toBe(ServiceOrderStatus.PENDING);
    expect(parked.retryCount).toBe(MAX_RETRIES);
    expect(parked.failureReason).toMatch(/outcome unknown, funds still held/);
    await expectHeld(userId);

    // Parked orders are out of both sweeps.
    await scheduler.expireStaleOrders();
    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders();
    expect(await readOrder(app, orderId)).toMatchObject({
      status: ServiceOrderStatus.PENDING,
      retryCount: MAX_RETRIES,
    });
    await expectHeld(userId);
  });

  it('crash mid provider call (stuck PROCESSING): the expiry sweep parks it with the funds held', async () => {
    // Simulates the process dying during the provider call: the call never returns, so the order is left
    // PROCESSING with the hold in place and no provider reference.
    jest.spyOn(app.get(DemoProvider), 'processRequest').mockImplementation(() => new Promise(() => undefined));

    const { userId, orderId } = await startRecharge('9876543211');
    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PROCESSING);
    await expectHeld(userId);

    await ageOrder(app, orderId);
    await scheduler.expireStaleOrders();

    const parked = await readOrder(app, orderId);
    expect(parked.status).toBe(ServiceOrderStatus.PROCESSING);
    expect(parked.retryCount).toBe(MAX_RETRIES);
    expect(parked.failureReason).toMatch(/outcome unknown, funds still held/);
    await expectHeld(userId);
  });

  it('pending through every retry: the poller parks it with an alert and the funds stay held', async () => {
    const { userId, orderId } = await startRecharge('9876543213');
    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING); // retryCount 1

    // The provider never makes up its mind.
    jest.spyOn(app.get(DemoProvider), 'checkStatus').mockResolvedValue({
      status: ProviderStatus.PENDING,
      message: 'still pending',
      raw: {},
    });

    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders(); // retryCount 2, rescheduled
    expect(await readOrder(app, orderId)).toMatchObject({ status: ServiceOrderStatus.PENDING, retryCount: 2 });

    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders(); // out of retries: parked, not silently dropped

    const parked = await readOrder(app, orderId);
    expect(parked).toMatchObject({ status: ServiceOrderStatus.PENDING, retryCount: MAX_RETRIES });
    expect(parked.failureReason).toMatch(/still reports pending after all retries — outcome unknown, funds still held/);
    await expectHeld(userId);
  });

  it('a cron that reaches an already-finalized order leaves it and the wallet untouched', async () => {
    const { userId, orderId } = await startRecharge('9876543211');
    const done = await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);
    const checkStatus = jest.spyOn(app.get(DemoProvider), 'checkStatus');

    // Reproduces the multi-instance race directly: an instance picked the order up while it was still open and
    // gets the lock only after another instance finalized it. Private methods are called because the race
    // cannot be timed from outside; the guard under test is the re-read under the lock.
    const internals = scheduler as unknown as {
      pollOne(id: string): Promise<void>;
      resolveStaleOne(id: string): Promise<void>;
    };
    await internals.pollOne(orderId);
    await internals.resolveStaleOne(orderId);

    expect(checkStatus).not.toHaveBeenCalled();
    const after = await readOrder(app, orderId);
    expect(after.status).toBe(ServiceOrderStatus.SUCCESS);
    expect(after.providerRaw).toEqual(done.providerRaw);
    await expectDebited(userId);
  });

  it('a recharge is refused when the available balance is too low, with nothing held', async () => {
    const { userId, accessToken } = await loginAs(app);
    await seedBalance(app, userId, 10_000); // ₹100 < ₹239
    const plan = await seededPlan(app, PLAN_RUPEES);

    const res = await initiateRecharge(app, accessToken, { mobileNumber: '9876543211', plan });

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    // User-facing amounts are rupees, formatted from paise (M4).
    expect(res.json().message).toBe('Insufficient available balance. Required: ₹239.00, Available: ₹100.00');
    const wallet = await readWallet(app, userId);
    expect(wallet).toMatchObject({ balance: 10_000, heldBalance: 0 });
    expect(await transactionsFor(app, userId)).toHaveLength(0);
  });
});
