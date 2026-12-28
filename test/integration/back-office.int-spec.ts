import { CmsAuditLog } from '@modules/database/entities/cms-audit-log.entity';
import { User } from '@modules/database/entities/user.entity';
import { WalletService } from '@modules/wallet/wallet.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CMSRole } from '@shared/enums/cms-enums';
import { UserStatus } from '@shared/enums/user-enums';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { authHeader, LoggedInUser, loginAs } from './support/auth';
import { cmsAuth, cmsLogin, CmsSession, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, truncateAllTables } from './support/db';

/**
 * Back office BO1: customer search and detail, transactions and ledger lists, CSV export, account actions.
 * Fixtures are inserted with exact UTC times where the test is about time; money entries go through WalletService.
 */
describe('Back office BO1: customers, transactions, ledger', () => {
  let app: NestFastifyApplication;
  let admin: CmsSession;
  let viewer: CmsSession;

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
    viewer = await cmsLogin(app, (await createCmsUser(app, CMSRole.VIEWER)).email);
  });

  const get = (url: string, session: CmsSession = admin) =>
    app.inject({ method: 'GET', url, headers: cmsAuth(session) });
  const post = (url: string, payload: Record<string, unknown>, session: CmsSession = admin) =>
    app.inject({ method: 'POST', url, headers: cmsAuth(session), payload });

  /** A top-up row at an exact UTC time (`wallet_topups.createdAt` is a naive UTC timestamp). */
  async function insertTopup(
    userId: string,
    o: { amountPaise: number; status?: string; at?: string; paymentId?: string; reviewReason?: string },
  ) {
    const id = randomUUID();
    const reference = `TOPUP_${id.slice(0, 8)}`;
    await dataSourceOf(app).query(
      `INSERT INTO wallet_topups (id, "referenceId", "userId", amount, gateway, status, "gatewayOrderId",
                                  "gatewayPaymentId", "reviewReason", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'demo', $5, $6, $7, $8, COALESCE($9::timestamp, now()), now())`,
      [
        id,
        reference,
        userId,
        o.amountPaise,
        o.status ?? 'success',
        `order_${id}`,
        o.paymentId ?? null,
        o.reviewReason ?? null,
        o.at ?? null,
      ],
    );
    return { id, reference };
  }

  /** A recharge order at an exact time (`service_orders.createdAt` is timestamptz). Amount in rupees, as stored. */
  async function insertRecharge(
    userId: string,
    o: { rupees: string; status?: string; at?: string; providerRef?: string },
  ) {
    const id = `SO_${randomUUID()}`;
    await dataSourceOf(app).query(
      `INSERT INTO service_orders (id, "userId", "transactionId", "serviceType", status, "targetIdentifier", amount,
                                   "providerId", "providerReferenceId", metadata, "createdAt")
       VALUES ($1, $2, $3, 'MOBILE_RECHARGE', $4, '9876500001', $5, 'DEMO', $6, '{"operatorId":"AIRTEL"}',
               COALESCE($7::timestamptz, now()))`,
      [id, userId, `TXN_${id}`, o.status ?? 'SUCCESS', o.rupees, o.providerRef ?? null, o.at ?? null],
    );
    return { id };
  }

  async function customer(): Promise<LoggedInUser> {
    return loginAs(app);
  }

  describe('access', () => {
    it('needs a CMS session: no token or a customer token gets 401; viewers read but cannot act or export', async () => {
      const user = await customer();
      expect((await app.inject({ method: 'GET', url: '/cms/customers' })).statusCode).toBe(401);
      expect(
        (await app.inject({ method: 'GET', url: '/cms/transactions', headers: authHeader(user.accessToken) }))
          .statusCode,
      ).toBe(401);

      expect((await get('/cms/customers', viewer)).statusCode).toBe(200);
      expect((await get(`/cms/customers/${user.userId}`, viewer)).statusCode).toBe(200);
      expect((await get('/cms/ledger', viewer)).statusCode).toBe(200);
      expect(
        (await post(`/cms/customers/${user.userId}/suspend`, { reason: 'testing roles' }, viewer)).statusCode,
      ).toBe(403);
      expect((await get('/cms/transactions/export', viewer)).statusCode).toBe(403);
      expect((await get('/cms/ledger/export', viewer)).statusCode).toBe(403);
    });

    it('refuses unknown filters and bad dates instead of returning everything', async () => {
      expect((await get('/cms/transactions?stauts=pending')).statusCode).toBe(422);
      expect((await get('/cms/transactions?from=25-12-2026')).statusCode).toBe(422);
      expect((await get('/cms/transactions?from=2026-02-30')).statusCode).toBe(422);
      expect((await get('/cms/transactions?cursor=not-a-cursor')).statusCode).toBe(422);
    });
  });

  describe('search', () => {
    it('finds a customer by phone in any common form, and money records by every reference', async () => {
      const user = await customer();
      const digits = user.phone.slice(3); // +91XXXXXXXXXX → 10 digits
      for (const q of [digits, `91${digits}`, user.phone, `${digits.slice(0, 5)} ${digits.slice(5)}`]) {
        const res = await get(`/cms/search?q=${encodeURIComponent(q)}`);
        expect(res.json().items).toEqual([
          expect.objectContaining({ kind: 'customer', id: user.userId, matched: 'phone' }),
        ]);
      }

      const topup = await insertTopup(user.userId, { amountPaise: 50_000, paymentId: 'pay_ABC123' });
      const order = await insertRecharge(user.userId, { rupees: '199.00', providerRef: 'OPREF-777' });
      const expectHit = async (q: string, kind: string, matched: string) => {
        const items = (await get(`/cms/search?q=${encodeURIComponent(q)}`)).json().items;
        expect(items).toEqual(
          expect.arrayContaining([expect.objectContaining({ kind, userId: user.userId, matched })]),
        );
      };
      await expectHit(topup.reference, 'topup', 'top-up reference');
      await expectHit('pay_ABC123', 'topup', 'gateway payment id');
      await expectHit(`order_${topup.id}`, 'topup', 'gateway order id');
      await expectHit(order.id, 'recharge', 'recharge id');
      await expectHit('OPREF-777', 'recharge', 'provider reference');

      expect((await get('/cms/search?q=nothing-matches-this')).json().items).toEqual([]);
    });
  });

  describe('transactions', () => {
    it('lists top-ups and recharges together, newest first, in paise, and pages without gaps or repeats', async () => {
      const user = await customer();
      await insertTopup(user.userId, { amountPaise: 10_000, at: '2026-12-20 10:00:00' });
      await insertRecharge(user.userId, { rupees: '199.00', at: '2026-12-20 11:00:00+00' });
      await insertTopup(user.userId, { amountPaise: 20_000, at: '2026-12-20 12:00:00' });
      await insertRecharge(user.userId, { rupees: '0.50', at: '2026-12-20 13:00:00+00' });
      // Same instant for two rows: the id breaks the tie, so paging stays stable.
      await insertTopup(user.userId, { amountPaise: 30_000, at: '2026-12-20 14:00:00' });
      await insertTopup(user.userId, { amountPaise: 40_000, at: '2026-12-20 14:00:00' });

      const seen: { kind: string; amountPaise: number; createdAt: string }[] = [];
      let cursor: string | null = null;
      do {
        const res = await get(`/cms/transactions?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        expect(res.statusCode).toBe(200);
        seen.push(...res.json().items);
        cursor = res.json().nextCursor;
      } while (cursor);

      expect(seen).toHaveLength(6);
      expect(seen.map((r) => r.createdAt.slice(0, 19))).toEqual([
        '2026-12-20T14:00:00',
        '2026-12-20T14:00:00',
        '2026-12-20T13:00:00',
        '2026-12-20T12:00:00',
        '2026-12-20T11:00:00',
        '2026-12-20T10:00:00',
      ]);
      // Rupees on recharges become paise: ₹199.00 → 19,900 and ₹0.50 → 50.
      expect(seen.find((r) => r.createdAt.startsWith('2026-12-20T11'))).toMatchObject({
        kind: 'recharge',
        amountPaise: 19_900,
      });
      expect(seen.find((r) => r.createdAt.startsWith('2026-12-20T13'))).toMatchObject({
        kind: 'recharge',
        amountPaise: 50,
      });
      expect(new Set(seen.map((r) => r.amountPaise)).size).toBe(6);
    });

    it('uses India days: 23:59 and 00:01 IST fall on different days, for both kinds of record', async () => {
      const user = await customer();
      // 2026-12-24 23:59:59 IST = 18:29:59 UTC; 2026-12-25 00:00:01 IST = 18:30:01 UTC.
      await insertTopup(user.userId, { amountPaise: 111, at: '2026-12-24 18:29:59' });
      await insertTopup(user.userId, { amountPaise: 222, at: '2026-12-24 18:30:01' });
      await insertRecharge(user.userId, { rupees: '3.33', at: '2026-12-24 18:29:59+00' });
      await insertRecharge(user.userId, { rupees: '4.44', at: '2026-12-24 18:30:01+00' });

      const onThe25th = (await get('/cms/transactions?from=2026-12-25&to=2026-12-25')).json().items;
      expect(onThe25th.map((r: { amountPaise: number }) => r.amountPaise).sort()).toEqual([222, 444]);
      const onThe24th = (await get('/cms/transactions?from=2026-12-24&to=2026-12-24')).json().items;
      expect(onThe24th.map((r: { amountPaise: number }) => r.amountPaise).sort()).toEqual([111, 333]);
    });

    it('filters by kind, outcome, gateway, provider, amount and flag; "pending" covers every unfinished recharge state', async () => {
      const user = await customer();
      await insertTopup(user.userId, { amountPaise: 50_000, status: 'pending' });
      await insertTopup(user.userId, { amountPaise: 60_000, status: 'success', reviewReason: 'Paid twice' });
      await insertRecharge(user.userId, { rupees: '10.00', status: 'INITIATED' });
      await insertRecharge(user.userId, { rupees: '20.00', status: 'PROCESSING' });
      await insertRecharge(user.userId, { rupees: '30.00', status: 'PENDING' });
      await insertRecharge(user.userId, { rupees: '40.00', status: 'FAILED' });

      const amounts = async (query: string) =>
        ((await get(`/cms/transactions?${query}`)).json().items as { amountPaise: number }[])
          .map((r) => r.amountPaise)
          .sort((a, b) => a - b);

      expect(await amounts('outcome=pending')).toEqual([1_000, 2_000, 3_000, 50_000]);
      expect(await amounts('kind=recharge&outcome=failed')).toEqual([4_000]);
      expect(await amounts('gateway=demo')).toEqual([50_000, 60_000]);
      expect(await amounts('provider=DEMO&minAmount=20&maxAmount=30')).toEqual([2_000, 3_000]);
      expect(await amounts('flaggedOnly=true')).toEqual([60_000]);
      expect(await amounts('outcome=refunded&kind=recharge')).toEqual([]);
      expect(await amounts(`userId=${randomUUID()}`)).toEqual([]);
    });

    it('shows a top-up with its webhook events and wallet entries, and a recharge with its provider answer', async () => {
      const user = await customer();
      const topup = await insertTopup(user.userId, { amountPaise: 25_000 });
      await app.get(WalletService).creditWallet({
        userId: user.userId,
        amount: 25_000,
        description: 'Wallet top-up',
        reference: topup.id,
        idempotencyKey: `load:${topup.id}`,
      });
      await dataSourceOf(app).query(
        `INSERT INTO payment_webhook_events (gateway, "eventId", "gatewayOrderId", status) VALUES ('demo', 'evt_1', $1, 'success')`,
        [`order_${topup.id}`],
      );

      const detail = (await get(`/cms/transactions/topup/${topup.id}`)).json();
      expect(detail).toMatchObject({ id: topup.id, amountPaise: 25_000, phone: user.phone, gateway: 'demo' });
      expect(detail.webhookEvents).toEqual([expect.objectContaining({ eventId: 'evt_1', status: 'success' })]);
      expect(detail.ledger).toEqual([
        expect.objectContaining({ type: 'credit', amountPaise: 25_000, balanceAfterPaise: 25_000 }),
      ]);
      expect(detail).not.toHaveProperty('gatewayResponse');

      const order = await insertRecharge(user.userId, { rupees: '199.00', status: 'FAILED' });
      const recharge = (await get(`/cms/transactions/recharge/${order.id}`)).json();
      expect(recharge).toMatchObject({ id: order.id, amountPaise: 19_900, operator: 'AIRTEL', status: 'FAILED' });

      expect((await get(`/cms/transactions/topup/${randomUUID()}`)).statusCode).toBe(404);
      expect((await get('/cms/transactions/recharge/SO_missing')).statusCode).toBe(404);
    });
  });

  describe('numbered pages', () => {
    const MINUTE = (n: number) => `2026-12-20 10:${String(n).padStart(2, '0')}:00`;

    it('gives the total, and every row exactly once across the pages, also when rows share a time', async () => {
      const user = await customer();
      for (let i = 0; i < 4; i++) {
        await insertTopup(user.userId, { amountPaise: 100 + i, at: MINUTE(i) });
        await insertRecharge(user.userId, { rupees: `${i + 1}.00`, at: `${MINUTE(i)}+00` });
      }
      const pages = [];
      for (const n of [1, 2, 3]) pages.push((await get(`/cms/transactions?page=${n}&limit=3`)).json());

      expect(pages.map((p) => [p.page, p.items.length, p.total, p.totalCapped])).toEqual([
        [1, 3, 8, false],
        [2, 3, 8, false],
        [3, 2, 8, false],
      ]);
      const byPage = pages.flatMap((p) => p.items.map((r: { id: string }) => r.id));
      const straight = (await get('/cms/transactions?limit=100')).json().items.map((r: { id: string }) => r.id);
      expect(byPage).toEqual(straight);
      expect(new Set(byPage).size).toBe(8);

      // Filters apply to the total too, and a page past the end is empty but still says how many there are.
      expect((await get('/cms/transactions?page=1&kind=topup')).json().total).toBe(4);
      expect((await get('/cms/transactions?page=9&limit=3')).json()).toMatchObject({ items: [], total: 8 });
      expect((await get('/cms/transactions?page=1&kind=recharge&outcome=refunded')).json()).toMatchObject({
        items: [],
        total: 0,
      });
    });

    it('keeps later pages still while new payments arrive, for transactions, ledger and customers', async () => {
      const user = await customer();
      const wallet = app.get(WalletService);
      const credit = (key: string) =>
        wallet.creditWallet({
          userId: user.userId,
          amount: 100,
          description: key,
          reference: key,
          idempotencyKey: key,
        });
      for (const key of ['K1', 'K2', 'K3']) {
        await insertTopup(user.userId, { amountPaise: 100 });
        await credit(key);
      }
      await customer();
      await customer();

      const addRow: Record<string, () => Promise<unknown>> = {
        transactions: () => insertTopup(user.userId, { amountPaise: 999 }),
        ledger: () => credit('K4'),
        customers: () => customer(),
      };
      for (const [list, add] of Object.entries(addRow)) {
        const first = (await get(`/cms/${list}?page=1&limit=2`)).json();
        const second = async (asOf?: string) =>
          (await get(`/cms/${list}?page=2&limit=2${asOf ? `&asOf=${encodeURIComponent(asOf)}` : ''}`)).json();
        const before = await second(first.asOf);
        await add();
        expect(await second(first.asOf)).toEqual(before);
        expect(before).toMatchObject({ total: 3, asOf: first.asOf });
        expect((await second()).total).toBe(4); // without asOf the new row counts
      }
    });

    it('refuses pages beyond the limit and malformed values', async () => {
      expect((await get('/cms/transactions?page=501&limit=100')).statusCode).toBe(422);
      expect((await get('/cms/transactions?page=500&limit=100')).statusCode).toBe(200);
      for (const query of ['page=0', 'page=x', 'page=1&asOf=yesterday', 'page=1&asOf=2026-13-45T00:00:00Z']) {
        expect((await get(`/cms/ledger?${query}`)).statusCode).toBe(422);
      }
    });
  });

  describe('ledger and customer page', () => {
    it('lists ledger entries across wallets and for one customer, and the customer page shows money, sessions and history', async () => {
      const a = await customer();
      const b = await customer();
      const wallet = app.get(WalletService);
      await wallet.creditWallet({
        userId: a.userId,
        amount: 10_000,
        description: 'x',
        reference: 'REF_A1',
        idempotencyKey: 'a1',
      });
      await wallet.creditWallet({
        userId: b.userId,
        amount: 5_000,
        description: 'y',
        reference: 'REF_B1',
        idempotencyKey: 'b1',
      });
      await wallet.creditWallet({
        userId: a.userId,
        amount: 2_500,
        description: 'z',
        reference: 'REF_A2',
        idempotencyKey: 'a2',
      });

      expect((await get('/cms/ledger')).json().items).toHaveLength(3);
      const forA = (await get(`/cms/ledger?userId=${a.userId}`)).json().items;
      expect(forA.map((e: { balanceAfterPaise: number }) => e.balanceAfterPaise)).toEqual([12_500, 10_000]);
      expect((await get('/cms/ledger?reference=REF_B1')).json().items).toEqual([
        expect.objectContaining({ userId: b.userId, phone: b.phone, amountPaise: 5_000 }),
      ]);

      const page = (await get(`/cms/customers/${a.userId}`)).json();
      expect(page).toMatchObject({
        id: a.userId,
        phone: a.phone, // in full for every role (owner decision D5)
        wallet: { balancePaise: 12_500, heldPaise: 0, availablePaise: 12_500 },
      });
      expect(page.ledger).toHaveLength(2);
      expect(page.sessions).toHaveLength(1);
      expect((await get(`/cms/customers/${a.userId}`, viewer)).json().phone).toBe(a.phone);

      const list = (await get('/cms/customers?limit=1')).json();
      expect(list.items).toHaveLength(1);
      expect(list.nextCursor).toEqual(expect.any(String));
      const second = (await get(`/cms/customers?limit=1&cursor=${list.nextCursor}`)).json();
      expect(second.items[0].id).not.toBe(list.items[0].id);
      expect((await get(`/cms/customers?phone=${a.phone.slice(3)}`)).json().items).toEqual([
        expect.objectContaining({ id: a.userId, balancePaise: 12_500 }),
      ]);
      expect((await get(`/cms/customers/${randomUUID()}`)).statusCode).toBe(404);
    });
  });

  describe('account actions', () => {
    it('suspending signs the customer out at once and is audited with the reason; unsuspending lets them back', async () => {
      const user = await customer();
      const balance = () =>
        app.inject({ method: 'GET', url: '/wallet/balance', headers: authHeader(user.accessToken) });
      expect((await balance()).statusCode).toBe(200);

      const res = await post(`/cms/customers/${user.userId}/suspend`, { reason: 'Fraud report, ticket 42' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ status: UserStatus.SUSPENDED, sessionsEnded: 1 });
      expect((await balance()).statusCode).toBe(401);

      const again = await post(`/cms/customers/${user.userId}/suspend`, { reason: 'Fraud report, ticket 42' });
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe(ErrorCodes.CMS_CUSTOMER_ACTION_RULE);

      expect(
        (await post(`/cms/customers/${user.userId}/unsuspend`, { reason: 'Cleared after review' })).statusCode,
      ).toBe(200);
      const stored = await dataSourceOf(app).getRepository(User).findOneByOrFail({ id: user.userId });
      expect(stored.status).toBe(UserStatus.ACTIVE);
      expect((await loginAs(app, user.phone)).accessToken).toEqual(expect.any(String));

      const audit = await dataSourceOf(app)
        .getRepository(CmsAuditLog)
        .find({ where: { entityType: 'customer', entityId: user.userId }, order: { createdAt: 'ASC' } });
      expect(audit.map((a) => a.action)).toEqual(['customer.suspend', 'customer.unsuspend']);
      expect(audit[0].after).toMatchObject({ reason: 'Fraud report, ticket 42', sessionsEnded: 1 });

      const page = (await get(`/cms/customers/${user.userId}`)).json();
      expect(page.cmsActions.map((a: { reason: string }) => a.reason)).toEqual([
        'Cleared after review',
        'Fraud report, ticket 42',
      ]);
    });

    it('"sign out everywhere" ends every session but leaves the account active; a reason is required', async () => {
      const user = await customer();
      await loginAs(app, user.phone); // a second device
      expect((await post(`/cms/customers/${user.userId}/revoke-sessions`, { reason: '' })).statusCode).toBe(422);

      const res = await post(`/cms/customers/${user.userId}/revoke-sessions`, { reason: 'Lost phone, ticket 7' });
      expect(res.json()).toMatchObject({ sessionsEnded: 2 });
      expect(
        (await app.inject({ method: 'GET', url: '/wallet/balance', headers: authHeader(user.accessToken) })).statusCode,
      ).toBe(401);
      expect((await dataSourceOf(app).getRepository(User).findOneByOrFail({ id: user.userId })).status).not.toBe(
        UserStatus.SUSPENDED,
      );
    });
  });

  describe('export', () => {
    it('downloads CSV with the filters applied, neutralises formula cells, and records the export', async () => {
      const user = await customer();
      await insertTopup(user.userId, { amountPaise: 12_345, paymentId: '=HYPERLINK("x")' });
      await insertRecharge(user.userId, { rupees: '199.00' });

      const res = await get('/cms/transactions/export?kind=topup');
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toMatch(
        /attachment; filename="onepe-transactions-\d{4}-\d{2}-\d{2}\.csv"/,
      );
      expect(res.headers['x-export-truncated']).toBe('false');
      const lines = res.body
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\r\n');
      expect(lines).toHaveLength(2); // header + the one top-up
      expect(lines[1]).toContain('123.45');
      expect(lines[1]).toContain(`'${user.phone}`);
      expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);

      const ledger = await get('/cms/ledger/export');
      expect(ledger.statusCode).toBe(200);

      const audit = await dataSourceOf(app)
        .getRepository(CmsAuditLog)
        .find({ where: { entityType: 'export' } });
      expect(audit.map((a) => a.action).sort()).toEqual(['export.ledger', 'export.transactions']);
      expect(audit.find((a) => a.action === 'export.transactions')?.after).toMatchObject({
        filters: { kind: 'topup' },
        rows: 1,
        truncated: false,
      });
    });
  });
});
