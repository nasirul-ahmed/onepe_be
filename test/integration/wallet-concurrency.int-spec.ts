import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { LedgerEntryType, WalletLedger } from '@modules/database/entities/wallet-ledger.entity';
import { MAX_RETRIES, ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { ProviderStatus } from '@modules/provider/interfaces/provider.interface';
import { ProviderStatsService } from '@modules/provider/provider-stats.service';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { DemoProvider } from '@modules/provider/providers/demo.provider';
import { ServiceOrderProcessor } from '@modules/service-order/service-order.processor';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { UsersService } from '@modules/users/users.service';
import { WalletService } from '@modules/wallet/wallet.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { TransactionStatus } from '@shared/enums/transaction.enum';
import { DataSource } from 'typeorm';
import { createTestApp } from './support/app';
import { loginAs } from './support/auth';
import {
  clearRedisState,
  createUserWithWallet,
  dataSourceOf,
  readUser,
  readWallet,
  transactionsFor,
  truncateAllTables,
  uniquePhone,
} from './support/db';
import { ageOrder, initiateRecharge, makeDueForPoll, readOrder, seededPlan, waitForOrder } from './support/recharge';

const PLAN_RUPEES = 239;
const PLAN_PAISE = 23_900;
const HOLD = 1_000; // paise per hold in the wallet-level races

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * M9: money operations on one wallet stay correct when they run at the same time, a replayed or failed
 * step leaves nothing half-done, and every hold ends exactly once. Real Postgres, real row locks.
 *
 * After each scenario `expectWalletInvariants` checks the rules from docs/m9-money-correctness.md:
 *   I1 heldBalance = sum of the wallet's open (processing) debit transactions
 *   I2 balance = ledger credits − ledger confirms
 *   I3 0 ≤ heldBalance ≤ balance
 *   I4 every debit has one RESERVE, and exactly one CONFIRM (completed) or RELEASE (failed), never both
 */
describe('Wallet money operations under concurrency (M9)', () => {
  let app: NestFastifyApplication;
  let ds: DataSource;
  let wallets: WalletService;

  beforeAll(async () => {
    app = await createTestApp();
    ds = dataSourceOf(app);
    wallets = app.get(WalletService);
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

  /** A user whose starting balance comes from a real credit, so the ledger explains every paisa (I2). */
  async function fundedUser(paise: number): Promise<{ userId: string; walletId: string }> {
    const { user, wallet } = await createUserWithWallet(app);
    await credit(user.id, paise, `seed_${user.id}`);
    return { userId: user.id, walletId: wallet.id };
  }

  function credit(userId: string, paise: number, key: string) {
    return wallets.creditWallet({
      userId,
      amount: paise,
      description: 'test credit',
      reference: key,
      idempotencyKey: key,
    });
  }

  function reserve(userId: string, reference: string, paise = HOLD) {
    return wallets.reserveBalance({
      userId,
      amount: paise,
      transactionId: reference,
      idempotencyKey: reference,
      description: 'test hold',
      metadata: { serviceType: 'MOBILE_RECHARGE' },
    });
  }

  async function expectWalletInvariants(walletId: string): Promise<void> {
    const [wallet] = await ds.query(
      `SELECT balance::bigint AS balance, "heldBalance"::bigint AS held FROM wallets WHERE id = $1`,
      [walletId],
    );
    const balance = Number(wallet.balance);
    const held = Number(wallet.held);

    const [{ open }] = await ds.query(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS open FROM transactions
        WHERE "walletId" = $1 AND type = 'debit' AND status = 'processing'`,
      [walletId],
    );
    const [{ net }] = await ds.query(
      `SELECT (COALESCE(SUM(amount) FILTER (WHERE type = 'credit'), 0)
             - COALESCE(SUM(amount) FILTER (WHERE type = 'confirm'), 0))::bigint AS net
         FROM wallet_ledger WHERE "walletId" = $1`,
      [walletId],
    );
    const badDebits = await ds.query(
      `SELECT t.reference, t.status,
              COUNT(*) FILTER (WHERE l.type = 'reserve') AS reserves,
              COUNT(*) FILTER (WHERE l.type = 'confirm') AS confirms,
              COUNT(*) FILTER (WHERE l.type = 'release') AS releases
         FROM transactions t
         LEFT JOIN wallet_ledger l ON l."walletId" = t."walletId" AND l."referenceId" = t.reference
        WHERE t."walletId" = $1 AND t.type = 'debit'
        GROUP BY t.reference, t.status
       HAVING COUNT(*) FILTER (WHERE l.type = 'reserve') <> 1
           OR (t.status = 'completed'  AND (COUNT(*) FILTER (WHERE l.type = 'confirm') <> 1 OR COUNT(*) FILTER (WHERE l.type = 'release') <> 0))
           OR (t.status = 'failed'     AND (COUNT(*) FILTER (WHERE l.type = 'release') <> 1 OR COUNT(*) FILTER (WHERE l.type = 'confirm') <> 0))
           OR (t.status = 'processing' AND (COUNT(*) FILTER (WHERE l.type IN ('confirm', 'release')) <> 0))`,
      [walletId],
    );

    expect({ held, balance }).toEqual({ held: Number(open), balance: Number(net) }); // I1, I2
    expect(held).toBeGreaterThanOrEqual(0); // I3
    expect(held).toBeLessThanOrEqual(balance); // I3
    expect(badDebits).toEqual([]); // I4
  }

  const fulfilled = (results: PromiseSettledResult<unknown>[]) =>
    results.filter((r) => r.status === 'fulfilled').length;
  const errorCode = (result: PromiseSettledResult<unknown>) =>
    result.status === 'rejected' ? (result.reason as { code?: unknown })?.code : undefined;

  describe('wallet-level races', () => {
    it('confirms racing new reserves on the same wallet lose no hold (bug 1: unlocked confirm)', async () => {
      const { userId, walletId } = await fundedUser(1_000_000);
      for (let i = 0; i < 10; i++) await reserve(userId, `old_${i}`);

      const results = await Promise.allSettled([
        ...Array.from({ length: 10 }, (_, i) => wallets.confirmHold(`old_${i}`)),
        ...Array.from({ length: 10 }, (_, i) => reserve(userId, `new_${i}`)),
      ]);

      expect(fulfilled(results)).toBe(20);
      const wallet = await readWallet(app, userId);
      expect(Number(wallet.heldBalance)).toBe(10 * HOLD);
      expect(Number(wallet.balance)).toBe(1_000_000 - 10 * HOLD);
      await expectWalletInvariants(walletId);
    });

    it('credits racing confirms on the same wallet lose no credit', async () => {
      const { userId, walletId } = await fundedUser(100_000);
      for (let i = 0; i < 10; i++) await reserve(userId, `hold_${i}`);

      const results = await Promise.allSettled([
        ...Array.from({ length: 10 }, (_, i) => wallets.confirmHold(`hold_${i}`)),
        ...Array.from({ length: 10 }, (_, i) => credit(userId, 500, `credit_${i}`)),
      ]);

      expect(fulfilled(results)).toBe(20);
      const wallet = await readWallet(app, userId);
      expect(Number(wallet.balance)).toBe(100_000 + 10 * 500 - 10 * HOLD);
      expect(Number(wallet.heldBalance)).toBe(0);
      await expectWalletInvariants(walletId);
    });

    it('confirm racing release on the same hold: exactly one wins (bug 2)', async () => {
      const { userId, walletId } = await fundedUser(100_000);
      for (let i = 0; i < 10; i++) await reserve(userId, `pair_${i}`);

      const pairs = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          Promise.allSettled([wallets.confirmHold(`pair_${i}`), wallets.releaseHold(`pair_${i}`, 'test failure')]),
        ),
      );

      for (const pair of pairs) {
        expect(fulfilled(pair)).toBe(1);
        expect(pair.map(errorCode).filter(Boolean)).toEqual([ErrorCodes.HOLD_STATE_CONFLICT]);
      }
      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(0);
      await expectWalletInvariants(walletId);
    });

    it('two reserves that together exceed the available balance: one succeeds, nothing is over-held', async () => {
      const users = await Promise.all(Array.from({ length: 5 }, () => fundedUser(1_000)));

      for (const { userId, walletId } of users) {
        const results = await Promise.allSettled([
          reserve(userId, `a_${userId}`, 600),
          reserve(userId, `b_${userId}`, 600),
        ]);

        expect(fulfilled(results)).toBe(1);
        expect(results.map(errorCode).filter(Boolean)).toEqual([ErrorCodes.INSUFFICIENT_BALANCE]);
        expect(Number((await readWallet(app, userId)).heldBalance)).toBe(600);
        await expectWalletInvariants(walletId);
      }
    });
  });

  describe('replays and final states', () => {
    it('a replayed reserve returns the original hold, changes nothing and leaves no transaction open (bug 3)', async () => {
      const { userId, walletId } = await fundedUser(10_000);
      const first = await reserve(userId, 'replayed');
      const second = await reserve(userId, 'replayed');

      expect(second.transaction.id).toBe(first.transaction.id);
      expect(Number(second.wallet.heldBalance)).toBe(HOLD);
      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(HOLD);

      const [{ open }] = await ds.query(
        `SELECT COUNT(*)::int AS open FROM pg_stat_activity
          WHERE datname = current_database() AND state LIKE 'idle in transaction%'`,
      );
      expect(open).toBe(0);
      await expectWalletInvariants(walletId);
    });

    it('confirm twice is a no-op the second time; the balance is debited once', async () => {
      const { userId, walletId } = await fundedUser(10_000);
      await reserve(userId, 'twice');

      await wallets.confirmHold('twice');
      await expect(wallets.confirmHold('twice')).resolves.toBeDefined();

      expect(Number((await readWallet(app, userId)).balance)).toBe(10_000 - HOLD);
      await expectWalletInvariants(walletId);
    });

    it('release twice is a no-op the second time', async () => {
      const { userId, walletId } = await fundedUser(10_000);
      await reserve(userId, 'released');

      await wallets.releaseHold('released', 'failed');
      await expect(wallets.releaseHold('released', 'failed')).resolves.toBeDefined();

      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(0);
      await expectWalletInvariants(walletId);
    });

    it('release after confirm is a conflict, not a silent success (bug 4); the wallet is unchanged', async () => {
      const { userId, walletId } = await fundedUser(10_000);
      await reserve(userId, 'confirmed');
      await wallets.confirmHold('confirmed');

      await expect(wallets.releaseHold('confirmed', 'late failure')).rejects.toMatchObject({
        code: ErrorCodes.HOLD_STATE_CONFLICT,
      });
      await expect(wallets.confirmHold('confirmed')).resolves.toBeDefined();
      expect(Number((await readWallet(app, userId)).balance)).toBe(10_000 - HOLD);
      await expectWalletInvariants(walletId);
    });

    it('confirm after release is a conflict; the funds stay available', async () => {
      const { userId, walletId } = await fundedUser(10_000);
      await reserve(userId, 'failed_first');
      await wallets.releaseHold('failed_first', 'failed');

      await expect(wallets.confirmHold('failed_first')).rejects.toMatchObject({ code: ErrorCodes.HOLD_STATE_CONFLICT });
      expect(Number((await readWallet(app, userId)).balance)).toBe(10_000);
      await expectWalletInvariants(walletId);
    });

    it('a ledger idempotency hit aborts the operation instead of committing the wallet change alone (bug 5)', async () => {
      const { userId, walletId } = await fundedUser(10_000);
      await reserve(userId, 'ledger_dup');
      // A CONFIRM entry for this hold that should not exist: the confirm must refuse, not pass silently.
      await ds.getRepository(WalletLedger).insert({
        walletId,
        amount: HOLD,
        type: LedgerEntryType.CONFIRM,
        referenceId: 'ledger_dup',
        balanceAfter: 0,
        idempotencyKey: `ledger_dup_${LedgerEntryType.CONFIRM}`,
        metadata: {},
      });

      await expect(wallets.confirmHold('ledger_dup')).rejects.toMatchObject({
        code: ErrorCodes.LEDGER_INVARIANT_VIOLATION,
      });
      const wallet = await readWallet(app, userId);
      expect({ balance: Number(wallet.balance), held: Number(wallet.heldBalance) }).toEqual({
        balance: 10_000,
        held: HOLD,
      });
      const [txn] = await transactionsFor(app, userId).then((t) => t.filter((x) => x.reference === 'ledger_dup'));
      expect(txn.status).toBe(TransactionStatus.PROCESSING);
    });
  });

  describe('all-or-nothing writes', () => {
    it('user creation that fails at the wallet leaves no user behind (I6)', async () => {
      const phone = uniquePhone();
      jest.spyOn(wallets, 'createWallet').mockRejectedValueOnce(new Error('wallet insert failed'));

      await expect(app.get(UsersService).createWithPhone(phone)).rejects.toThrow('wallet insert failed');
      expect(await readUser(app, phone)).toBeNull();
    });

    it('recharge initiation that fails at the order insert leaves no hold (bug 6)', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      jest.spyOn(app.get(ServiceOrderRepository), 'create').mockRejectedValueOnce(new Error('order insert failed'));

      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, PLAN_RUPEES),
      });

      expect(res.statusCode).toBeGreaterThanOrEqual(500);
      const wallet = await readWallet(app, userId);
      expect(Number(wallet.heldBalance)).toBe(0);
      expect((await transactionsFor(app, userId)).filter((t) => t.type === 'debit')).toEqual([]);
      await expectWalletInvariants(wallet.id);
    });

    it('finalizing success that fails at the order update leaves the hold and the order untouched (bug 6)', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const orders = app.get(ServiceOrderRepository);
      const transition = orders.transition.bind(orders);
      const spy = jest
        .spyOn(orders, 'transition')
        .mockImplementation((id, from, data, manager) =>
          data.status === ServiceOrderStatus.SUCCESS
            ? Promise.reject(new Error('order update failed'))
            : transition(id, from, data, manager),
        );

      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();

      for (let i = 0; i < 50 && !spy.mock.calls.some(([, , data]) => data.status === ServiceOrderStatus.SUCCESS); i++) {
        await sleep(100);
      }
      await sleep(300);

      const wallet = await readWallet(app, userId);
      expect({ balance: Number(wallet.balance), held: Number(wallet.heldBalance) }).toEqual({
        balance: 100_000,
        held: PLAN_PAISE,
      });
      expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.PROCESSING);
      await expectWalletInvariants(wallet.id);
    });
  });

  describe('order processing', () => {
    it('a duplicate process event calls the provider once (bug 7)', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const provider = app.get(DemoProvider);
      const realProcess = provider.processRequest.bind(provider);
      const processSpy = jest.spyOn(provider, 'processRequest').mockImplementation(async (req) => {
        await sleep(300); // keep the first call in flight while the duplicates arrive
        return realProcess(req);
      });

      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();
      const processor = app.get(ServiceOrderProcessor);
      await Promise.allSettled([processor.handle({ orderId }), processor.handle({ orderId })]);
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);
      await sleep(500);

      expect(processSpy).toHaveBeenCalledTimes(1);
      const wallet = await readWallet(app, userId);
      expect(Number(wallet.balance)).toBe(100_000 - PLAN_PAISE);
      await expectWalletInvariants(wallet.id);
    });

    it('the provider id is saved before the provider call, so a crash mid-call still knows who to ask (M9.8)', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      jest.spyOn(app.get(DemoProvider), 'processRequest').mockRejectedValueOnce(new Error('socket hang up'));

      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const order = await waitForOrder(app, res.json().orderId, (o) => o.status === ServiceOrderStatus.PENDING);

      expect(order.providerId).toBe(app.get(DemoProvider).getId());
    });

    it('status checks ask the provider that took the order, not the current leader (M9.8)', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543213', // pending, then success
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
      const factory = app.get(ProviderFactory);
      const find = jest.spyOn(factory, 'find');
      const resolve = jest.spyOn(factory, 'resolve');

      await makeDueForPoll(app, orderId);
      await app.get(ServiceOrderScheduler).pollPendingOrders();

      expect(find).toHaveBeenCalledWith(app.get(DemoProvider).getId());
      expect(resolve).not.toHaveBeenCalled(); // no leader fallback for an order that knows its provider
      expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.SUCCESS);
    });

    it('a status check for a provider that is no longer registered parks the order with the funds held', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543213',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
      await ds.query(`UPDATE service_orders SET "providerId" = 'RETIRED' WHERE id = $1`, [orderId]);
      const checkStatus = jest.spyOn(app.get(DemoProvider), 'checkStatus');

      await makeDueForPoll(app, orderId);
      await app.get(ServiceOrderScheduler).pollPendingOrders();

      const order = await readOrder(app, orderId);
      expect({ status: order.status, retryCount: order.retryCount }).toEqual({
        status: ServiceOrderStatus.PENDING,
        retryCount: MAX_RETRIES,
      });
      expect(checkStatus).not.toHaveBeenCalled(); // never a stand-in provider whose "not found" would release funds
      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(PLAN_PAISE);
    });

    it('a finished order is not brought back to PENDING by a provider call that was still in flight', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const processor = app.get(ServiceOrderProcessor);
      // While the provider call is in flight the order is finalized elsewhere (as the expiry sweep could), then
      // the call returns PENDING.
      jest.spyOn(app.get(DemoProvider), 'processRequest').mockImplementationOnce(async (req) => {
        await processor.finalizeSuccess(req.orderId, 'REF_FROM_SWEEP');
        return { status: ProviderStatus.PENDING, providerReferenceId: 'REF_LATE', message: 'pending', raw: {} };
      });

      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);
      await sleep(500);

      expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.SUCCESS);
      await expectWalletInvariants((await readWallet(app, userId)).id);
    });

    it('a provider success after the hold was released parks the order; nothing changes and no stats are recorded', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543213',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
      await wallets.releaseHold(orderId, 'released out of band'); // the hold already ended the other way
      const recordSuccess = jest.spyOn(app.get(ProviderStatsService), 'recordSuccess');

      await app.get(ServiceOrderProcessor).finalizeSuccess(orderId, 'REF');

      const order = await readOrder(app, orderId);
      expect({ status: order.status, retryCount: order.retryCount }).toEqual({
        status: ServiceOrderStatus.PENDING,
        retryCount: MAX_RETRIES,
      });
      expect(order.failureReason).toMatch(/manual reconciliation/);
      expect(recordSuccess).not.toHaveBeenCalled();
      const wallet = await readWallet(app, userId);
      expect({ balance: Number(wallet.balance), held: Number(wallet.heldBalance) }).toEqual({
        balance: 100_000,
        held: 0,
      });
    });

    it('a ledger entry that already exists parks the order instead of retrying it every minute', async () => {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543213',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      const { orderId } = res.json();
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
      const wallet = await readWallet(app, userId);
      await ds.getRepository(WalletLedger).insert({
        walletId: wallet.id,
        amount: PLAN_PAISE,
        type: LedgerEntryType.CONFIRM,
        referenceId: orderId,
        balanceAfter: 0,
        idempotencyKey: `${orderId}_${LedgerEntryType.CONFIRM}`,
        metadata: {},
      });

      await app.get(ServiceOrderProcessor).finalizeSuccess(orderId, 'REF');

      expect((await readOrder(app, orderId)).retryCount).toBe(MAX_RETRIES);
      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(PLAN_PAISE);
    });
  });

  it('a hold on a wallet frozen mid-recharge can still be confirmed and released', async () => {
    const { userId, walletId } = await fundedUser(10_000);
    await reserve(userId, 'frozen_confirm');
    await reserve(userId, 'frozen_release');
    await ds.query(`UPDATE wallets SET status = 'suspended' WHERE id = $1`, [walletId]);

    await expect(wallets.confirmHold('frozen_confirm')).resolves.toMatchObject({ applied: true });
    await expect(wallets.releaseHold('frozen_release', 'failed')).resolves.toMatchObject({ applied: true });
    await expect(reserve(userId, 'frozen_new')).rejects.toMatchObject({ code: ErrorCodes.WALLET_NOT_ACTIVE });
    await expectWalletInvariants(walletId);
  });
  describe('orders that were never processed (M9.9)', () => {
    /** Starts a recharge whose processing dies before the claim (as a crash or a lost event would). */
    async function unclaimedOrder() {
      const { userId, accessToken } = await loginAs(app);
      await credit(userId, 100_000, `seed_${userId}`);
      // Phase C: initiate checks canTakeNewOrders(); the processor picks with forNewOrder(), which "dies" here.
      const factory = app.get(ProviderFactory);
      jest.spyOn(factory, 'canTakeNewOrders').mockReturnValueOnce(true);
      jest.spyOn(factory, 'forNewOrder').mockImplementationOnce(() => {
        throw new Error('process died before claiming');
      });
      const res = await initiateRecharge(app, accessToken, {
        mobileNumber: '9876543211',
        plan: await seededPlan(app, PLAN_RUPEES),
      });
      expect(res.statusCode).toBe(201);
      const { orderId } = res.json();
      await sleep(300); // let the failed handler run
      expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.INITIATED);
      return { userId, orderId };
    }

    it('after 90 s the hold is released and the order FAILED, without calling the provider', async () => {
      const { userId, orderId } = await unclaimedOrder();
      const processRequest = jest.spyOn(app.get(DemoProvider), 'processRequest');
      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(PLAN_PAISE);

      await ageOrder(app, orderId);
      await app.get(ServiceOrderScheduler).expireStaleOrders();

      const order = await readOrder(app, orderId);
      expect(order.status).toBe(ServiceOrderStatus.FAILED);
      expect(order.failureReason).toMatch(/money returned/);
      const wallet = await readWallet(app, userId);
      expect({ balance: Number(wallet.balance), held: Number(wallet.heldBalance) }).toEqual({
        balance: 100_000,
        held: 0,
      });
      const [txn] = (await transactionsFor(app, userId)).filter((t) => t.reference === orderId);
      expect(txn.status).toBe(TransactionStatus.FAILED);
      expect(processRequest).not.toHaveBeenCalled();
      await expectWalletInvariants(wallet.id);
    });

    it('a recent unclaimed order is left alone', async () => {
      const { userId, orderId } = await unclaimedOrder();

      await app.get(ServiceOrderScheduler).expireStaleOrders();

      expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.INITIATED);
      expect(Number((await readWallet(app, userId)).heldBalance)).toBe(PLAN_PAISE);
    });

    it('the sweep racing a late claim ends one way only: failed and refunded, or processed and charged', async () => {
      const results: string[] = [];
      for (let i = 0; i < 5; i++) {
        const { userId, orderId } = await unclaimedOrder();
        const processRequest = jest.spyOn(app.get(DemoProvider), 'processRequest');
        const processor = app.get(ServiceOrderProcessor);

        await Promise.allSettled([processor.failUnclaimed(orderId, 'swept'), processor.handle({ orderId })]);
        const order = await waitForOrder(app, orderId, (o) =>
          [ServiceOrderStatus.FAILED, ServiceOrderStatus.SUCCESS].includes(o.status),
        );
        const wallet = await readWallet(app, userId);

        if (order.status === ServiceOrderStatus.FAILED) {
          expect(processRequest).not.toHaveBeenCalled(); // refunded orders never reached the provider
          expect(Number(wallet.balance)).toBe(100_000);
        } else {
          expect(processRequest).toHaveBeenCalledTimes(1);
          expect(Number(wallet.balance)).toBe(100_000 - PLAN_PAISE);
        }
        expect(Number(wallet.heldBalance)).toBe(0);
        await expectWalletInvariants(wallet.id);
        results.push(order.status);
        processRequest.mockRestore();
      }
      expect(results).toHaveLength(5);
    });
  });
});
