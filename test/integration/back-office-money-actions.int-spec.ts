import { CmsAuditLog } from '@modules/database/entities/cms-audit-log.entity';
import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { TransactionStatus } from '@shared/enums/transaction.enum';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { loginAs } from './support/auth';
import { cmsAuth, cmsLogin, CmsSession, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, ledgerFor, readWallet, transactionsFor, truncateAllTables } from './support/db';
import {
  ageOrder,
  initiateRecharge,
  makeDueForPoll,
  readOrder,
  seedBalance,
  seededPlan,
  waitForOrder,
} from './support/recharge';

const START_BALANCE = 100_000; // ₹1000
const PLAN_RUPEES = 239;
const PLAN_PAISE = 23_900;

/**
 * Back office BO3: manual money actions with two-person approval (D1), the pending-recharge and flagged-top-up
 * queues, "check status now", and owner alerts. Money moves through the real wallet and order paths; races run
 * against real Postgres.
 */
describe('Back office BO3: money actions, queues, owner alerts', () => {
  let app: NestFastifyApplication;
  let scheduler: ServiceOrderScheduler;
  let owner: CmsSession;
  let adminA: CmsSession;
  let adminB: CmsSession;
  let editor: CmsSession;
  let viewer: CmsSession;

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
    owner = await cmsLogin(app, (await createCmsUser(app, CMSRole.SUPER_ADMIN)).email);
    adminA = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
    adminB = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
    editor = await cmsLogin(app, (await createCmsUser(app, CMSRole.EDITOR)).email);
    viewer = await cmsLogin(app, (await createCmsUser(app, CMSRole.VIEWER)).email);
  });

  const get = (url: string, s: CmsSession) => app.inject({ method: 'GET', url, headers: cmsAuth(s) });
  const post = (url: string, s: CmsSession, payload: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url, headers: cmsAuth(s), payload });
  const sql = (q: string, params: unknown[] = []) => dataSourceOf(app).query(q, params);

  /** A ₹239 recharge from a fresh customer with ₹1000. The number's last digit picks the demo outcome. */
  async function startRecharge(mobileNumber: string) {
    const { userId, accessToken } = await loginAs(app);
    await seedBalance(app, userId, START_BALANCE);
    const res = await initiateRecharge(app, accessToken, { mobileNumber, plan: await seededPlan(app, PLAN_RUPEES) });
    expect(res.statusCode).toBe(201);
    return { userId, orderId: (res.json() as { orderId: string }).orderId };
  }

  /** …5: the provider call throws with no reference, then the expiry sweep parks it with the funds held. */
  async function parkedRecharge() {
    const r = await startRecharge('9876543215');
    await waitForOrder(app, r.orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    await ageOrder(app, r.orderId);
    await scheduler.expireStaleOrders();
    expect((await readOrder(app, r.orderId)).failureReason).toMatch(/outcome unknown, funds still held/);
    return r;
  }

  /** Past the processor's manual-settle age (10 min): the system has stopped working on it, though it is not parked. */
  const oldEnoughToSettle = (orderId: string) =>
    sql(`UPDATE service_orders SET "createdAt" = now() - interval '11 minutes' WHERE id = $1`, [orderId]);

  const ask = (s: CmsSession, orderId: string, kind: string, extra: Record<string, unknown> = {}) =>
    post('/cms/money-actions', s, {
      kind,
      targetId: orderId,
      reason: 'Provider portal shows the final status (ticket 42)',
      requestKey: randomUUID(),
      ...extra,
    });

  async function ledgerTypes(userId: string) {
    return (await ledgerFor(app, (await readWallet(app, userId)).id)).map((e) => e.type);
  }

  async function expectHeld(userId: string) {
    const wallet = await readWallet(app, userId);
    expect({ balance: wallet.balance, held: wallet.heldBalance }).toEqual({ balance: START_BALANCE, held: PLAN_PAISE });
    expect(await ledgerTypes(userId)).toEqual([LedgerEntryType.RESERVE]);
  }

  async function expectReleasedOnce(userId: string) {
    const wallet = await readWallet(app, userId);
    expect({ balance: wallet.balance, held: wallet.heldBalance }).toEqual({ balance: START_BALANCE, held: 0 });
    expect(await ledgerTypes(userId)).toEqual([LedgerEntryType.RESERVE, LedgerEntryType.RELEASE]);
    expect((await transactionsFor(app, userId))[0].status).toBe(TransactionStatus.FAILED);
  }

  async function expectDebitedOnce(userId: string) {
    const wallet = await readWallet(app, userId);
    expect({ balance: wallet.balance, held: wallet.heldBalance }).toEqual({
      balance: START_BALANCE - PLAN_PAISE,
      held: 0,
    });
    expect(await ledgerTypes(userId)).toEqual([LedgerEntryType.RESERVE, LedgerEntryType.CONFIRM]);
    expect((await transactionsFor(app, userId))[0].status).toBe(TransactionStatus.COMPLETED);
  }

  const alertKinds = async () =>
    (await sql(`SELECT kind FROM cms_owner_alerts ORDER BY "createdAt", kind`)).map((r: { kind: string }) => r.kind);

  it('roles: every role reads; only super admins and admins ask, approve, check or review; alerts are owner-only', async () => {
    for (const url of ['/cms/money-actions', '/cms/recharges/pending', '/cms/topups/flagged']) {
      expect((await get(url, viewer)).statusCode).toBe(200);
    }
    for (const s of [viewer, editor]) {
      expect((await ask(s, 'SO_x', 'recharge_force_failed')).statusCode).toBe(403);
      expect((await post(`/cms/money-actions/${randomUUID()}/approve`, s)).statusCode).toBe(403);
      expect((await post('/cms/recharges/SO_x/check-status', s)).statusCode).toBe(403);
      expect((await post(`/cms/topups/${randomUUID()}/review`, s, { note: 'looked at it' })).statusCode).toBe(403);
    }
    expect((await get('/cms/alerts', adminA)).statusCode).toBe(403);
    expect((await get('/cms/alerts', owner)).statusCode).toBe(200);
    expect((await ask(adminA, 'SO_missing', 'wallet_credit')).statusCode).toBe(422);
  });

  it('force FAILED on a parked recharge: nothing moves until a second admin approves; then the hold is released once', async () => {
    const { userId, orderId } = await parkedRecharge();

    const key = randomUUID();
    const first = await ask(adminA, orderId, 'recharge_force_failed', { requestKey: key });
    expect(first.statusCode).toBe(200);
    const action = first.json();
    expect(action).toMatchObject({ status: 'pending_approval', amountPaise: PLAN_PAISE, targetId: orderId });
    await expectHeld(userId);

    // A double-submit with the same key returns the same request; someone else can't queue a second one.
    expect((await ask(adminA, orderId, 'recharge_force_failed', { requestKey: key })).json().id).toBe(action.id);
    expect((await ask(adminB, orderId, 'recharge_force_success')).statusCode).toBe(409);
    expect((await sql(`SELECT count(*)::int AS n FROM cms_money_actions`))[0].n).toBe(1);

    // The maker can't approve their own request.
    expect((await post(`/cms/money-actions/${action.id}/approve`, adminA)).statusCode).toBe(403);
    await expectHeld(userId);

    const approved = await post(`/cms/money-actions/${action.id}/approve`, adminB, { note: 'Checked the portal' });
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({
      status: 'executed',
      checkerEmail: adminB.email,
      result: { orderStatusBefore: 'PENDING', holdApplied: true },
    });
    expect(await readOrder(app, orderId)).toMatchObject({ status: ServiceOrderStatus.FAILED });
    expect((await readOrder(app, orderId)).failureReason).toMatch(/^Marked failed by staff:/);
    await expectReleasedOnce(userId);

    // Approving again changes nothing.
    expect((await post(`/cms/money-actions/${action.id}/approve`, owner)).statusCode).toBe(409);
    await expectReleasedOnce(userId);

    const audit = await dataSourceOf(app).getRepository(CmsAuditLog).findBy({ entityId: action.id });
    expect(audit.map((a) => a.action).sort()).toEqual(['money_action.approve', 'money_action.request']);
    expect(await alertKinds()).toEqual(['money_action.requested', 'money_action.executed']);
  });

  it('force SUCCESS with a provider reference: the hold is confirmed and the balance debited once', async () => {
    const { userId, orderId } = await parkedRecharge();
    const action = (
      await ask(adminB, orderId, 'recharge_force_success', { providerReferenceId: 'MANUAL-REF-1' })
    ).json();
    const res = await post(`/cms/money-actions/${action.id}/approve`, owner);
    expect(res.json().status).toBe('executed');
    expect(await readOrder(app, orderId)).toMatchObject({
      status: ServiceOrderStatus.SUCCESS,
      providerReferenceId: 'MANUAL-REF-1',
    });
    await expectDebitedOnce(userId);
  });

  it('two approvers at the same moment: it executes once and the money moves once', async () => {
    const { userId, orderId } = await parkedRecharge();
    const action = (await ask(adminA, orderId, 'recharge_force_failed')).json();

    const results = await Promise.all([
      post(`/cms/money-actions/${action.id}/approve`, adminB),
      post(`/cms/money-actions/${action.id}/approve`, owner),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    await expectReleasedOnce(userId);
    expect((await sql(`SELECT status FROM cms_money_actions`))[0].status).toBe('executed');
  });

  it('the scheduler settled it first: the approval is recorded as failed and moves no money', async () => {
    const { userId, orderId } = await startRecharge('9876543213'); // pending, then success on the next poll
    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    await oldEnoughToSettle(orderId);
    const action = (await ask(adminA, orderId, 'recharge_force_failed')).json();

    await makeDueForPoll(app, orderId);
    await scheduler.pollPendingOrders();
    expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.SUCCESS);

    // Two approvers at once on a request that can't run: one failure is recorded, audited and alerted, not two.
    const results = await Promise.all([
      post(`/cms/money-actions/${action.id}/approve`, adminB),
      post(`/cms/money-actions/${action.id}/approve`, owner),
    ]);
    // The slower one sees the recorded failure, or, if it came after that, that the request is closed.
    const answered = results.filter((res) => res.statusCode === 200);
    expect(answered.length).toBeGreaterThan(0);
    for (const res of answered) {
      expect(res.json()).toMatchObject({
        status: 'failed',
        result: { error: expect.stringMatching(/already SUCCESS/) },
      });
    }
    for (const res of results) expect([200, 409]).toContain(res.statusCode);
    await expectDebitedOnce(userId);
    expect((await alertKinds()).filter((k) => k === 'money_action.failed')).toHaveLength(1);
    expect(await sql(`SELECT 1 FROM cms_audit_log WHERE action = 'money_action.failed'`)).toHaveLength(1);
  });

  it('approval racing the scheduler: whichever wins, the order and the wallet agree and the money moves once', async () => {
    const { userId, orderId } = await startRecharge('9876543213');
    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    await oldEnoughToSettle(orderId);
    const action = (await ask(adminA, orderId, 'recharge_force_failed')).json();
    await makeDueForPoll(app, orderId);

    await Promise.all([scheduler.pollPendingOrders(), post(`/cms/money-actions/${action.id}/approve`, adminB)]);

    const order = await readOrder(app, orderId);
    const [{ status }] = await sql(`SELECT status FROM cms_money_actions`);
    if (order.status === ServiceOrderStatus.FAILED) {
      expect(status).toBe('executed');
      await expectReleasedOnce(userId);
    } else {
      expect(order.status).toBe(ServiceOrderStatus.SUCCESS);
      expect(status).toBe('failed');
      await expectDebitedOnce(userId);
    }
  });

  it('a recharge the system is still working on cannot be settled by hand; nor can a provider reference be replaced', async () => {
    const { userId, orderId } = await startRecharge('9876543213');
    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    const young = await ask(adminA, orderId, 'recharge_force_failed');
    expect(young.statusCode).toBe(409);
    expect(young.json().message).toMatch(/still working on this recharge/);

    await oldEnoughToSettle(orderId);
    const { providerReferenceId } = await readOrder(app, orderId);
    expect(providerReferenceId).toBeTruthy();
    const action = (await ask(adminA, orderId, 'recharge_force_success', { providerReferenceId: 'TYPO-REF' })).json();
    const res = await post(`/cms/money-actions/${action.id}/approve`, adminB);
    expect(res.json()).toMatchObject({
      status: 'failed',
      result: { error: expect.stringMatching(/different provider reference/) },
    });
    expect(await readOrder(app, orderId)).toMatchObject({ status: ServiceOrderStatus.PENDING, providerReferenceId });
    await expectHeld(userId);
  });

  it('an expired request cannot run, shows as expired, and no longer blocks a new request', async () => {
    const { userId, orderId } = await parkedRecharge();
    const action = (await ask(adminA, orderId, 'recharge_force_failed')).json();
    await sql(`UPDATE cms_money_actions SET "expiresAt" = now() - interval '1 minute'`);

    expect((await post(`/cms/money-actions/${action.id}/approve`, adminB)).statusCode).toBe(409);
    await expectHeld(userId);
    expect((await get(`/cms/money-actions/${action.id}`, viewer)).json().status).toBe('expired');
    expect((await get('/cms/money-actions?status=expired', viewer)).json().items).toHaveLength(1);
    expect((await ask(adminB, orderId, 'recharge_force_failed')).statusCode).toBe(200);
  });

  it('reject needs another person and a note; withdraw is for the maker only; neither moves money', async () => {
    const { userId, orderId } = await parkedRecharge();
    const a1 = (await ask(adminA, orderId, 'recharge_force_failed')).json();
    expect((await post(`/cms/money-actions/${a1.id}/reject`, adminA, { note: 'changed my mind' })).statusCode).toBe(
      403,
    );
    expect((await post(`/cms/money-actions/${a1.id}/reject`, adminB, {})).statusCode).toBe(422);
    const rejected = await post(`/cms/money-actions/${a1.id}/reject`, adminB, { note: 'Portal says success' });
    expect(rejected.json()).toMatchObject({ status: 'rejected', decisionNote: 'Portal says success' });

    const a2 = (await ask(adminA, orderId, 'recharge_force_success')).json();
    expect((await post(`/cms/money-actions/${a2.id}/cancel`, adminB)).statusCode).toBe(403);
    expect((await post(`/cms/money-actions/${a2.id}/cancel`, adminA)).json().status).toBe('cancelled');
    expect((await post(`/cms/money-actions/${a2.id}/approve`, adminB)).statusCode).toBe(409);
    await expectHeld(userId);
    expect((await get('/cms/money-actions?mine=true', adminA)).json().items).toHaveLength(2);
  });

  it('pending queue lists parked recharges with their open request; check status now settles a definite answer', async () => {
    const parked = await parkedRecharge();
    const pending = await startRecharge('9876543213');
    await waitForOrder(app, pending.orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    const action = (await ask(adminA, parked.orderId, 'recharge_force_failed')).json();

    const queue = (await get('/cms/recharges/pending', viewer)).json();
    expect(queue.items.map((i: { id: string }) => i.id)).toEqual([parked.orderId, pending.orderId]);
    expect(queue.items[0]).toMatchObject({ parked: true, openRequestId: action.id, amountPaise: PLAN_PAISE });
    expect(queue.items[1]).toMatchObject({ parked: false, openRequestId: null });

    // No provider reference: nothing to ask, nothing changes.
    const unknown = await post(`/cms/recharges/${parked.orderId}/check-status`, adminB);
    expect(unknown.json()).toMatchObject({ answer: 'unknown', status: 'PENDING' });
    await expectHeld(parked.userId);

    // The provider now reports success: settled through the normal path, audited, owner told.
    const settled = await post(`/cms/recharges/${pending.orderId}/check-status`, adminB);
    expect(settled.json()).toMatchObject({ answer: 'success', status: 'SUCCESS' });
    await expectDebitedOnce(pending.userId);
    const audit = await dataSourceOf(app).getRepository(CmsAuditLog).findBy({ action: 'recharge.check_status' });
    expect(audit).toHaveLength(2);
    expect(await alertKinds()).toContain('recharge.check_status');
  });

  it('flagged top-ups: reviewed once with a note, then listed as reviewed; the owner is told', async () => {
    const { userId } = await loginAs(app);
    const id = randomUUID();
    await sql(
      `INSERT INTO wallet_topups (id, "referenceId", "userId", amount, gateway, status, "gatewayOrderId", "reviewReason",
                                  "createdAt", "updatedAt")
       VALUES ($1, 'TOPUP_FLAG1', $2, 50000, 'demo', 'success', 'order_flag1', 'Paid amount differs from the order',
               now() AT TIME ZONE 'UTC', now())`,
      [id, userId],
    );
    expect((await get('/cms/topups/flagged', viewer)).json().items).toEqual([
      expect.objectContaining({ id, reviewReason: 'Paid amount differs from the order', reviewedAt: null }),
    ]);
    expect((await post(`/cms/topups/${id}/review`, adminA, { note: 'Gateway shows ₹500 paid' })).statusCode).toBe(200);
    expect((await post(`/cms/topups/${id}/review`, adminB, { note: 'again' })).statusCode).toBe(409);
    expect((await get('/cms/topups/flagged', viewer)).json().items).toHaveLength(0);
    expect((await get('/cms/topups/flagged?state=reviewed', viewer)).json().items).toEqual([
      expect.objectContaining({ id, reviewNote: 'Gateway shows ₹500 paid', reviewedByEmail: adminA.email }),
    ]);
    expect(await alertKinds()).toEqual(['topup.reviewed']);
  });

  it('owner alerts: account actions raise one; the owner sees the count and marks them seen', async () => {
    const { userId } = await loginAs(app);
    expect((await post(`/cms/customers/${userId}/suspend`, adminA, { reason: 'Suspected fraud' })).statusCode).toBe(
      200,
    );
    expect((await post(`/cms/customers/${userId}/unsuspend`, adminA, { reason: 'Cleared' })).statusCode).toBe(200);

    expect((await get('/cms/alerts/count', owner)).json()).toEqual({ unseen: 2 });
    const list = (await get('/cms/alerts', owner)).json();
    expect(list.items.map((a: { kind: string }) => a.kind)).toEqual(['customer.unsuspend', 'customer.suspend']);
    expect(list.items[1]).toMatchObject({ severity: 'warning', actorEmail: adminA.email, entityId: userId });
    expect(list.items[1].summary).toMatch(/Suspected fraud/);

    expect((await post(`/cms/alerts/${list.items[0].id}/seen`, owner)).json()).toEqual({ changed: 1 });
    expect((await get('/cms/alerts/count', owner)).json()).toEqual({ unseen: 1 });
    expect((await get('/cms/alerts?unseenOnly=true', owner)).json().items).toHaveLength(1);
    expect((await post('/cms/alerts/seen-all', owner)).json()).toEqual({ changed: 1 });
    expect((await get('/cms/alerts/count', owner)).json()).toEqual({ unseen: 0 });
    expect((await post(`/cms/alerts/${randomUUID()}/seen`, owner)).statusCode).toBe(404);
  });
});
