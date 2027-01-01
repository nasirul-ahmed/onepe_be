import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { InboxItem, InboxService } from '@modules/notification/inbox.service';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { CMSRole } from '@shared/enums/cms-enums';
import { NotificationCategory } from '@shared/enums/notification.enum';
import { createHmac, randomUUID } from 'crypto';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, LoggedInUser, loginAs } from './support/auth';
import { billerByCode, seedBillServices } from './support/catalogue';
import { cmsAuth, cmsLogin, createCmsUser } from './support/cms';
import { clearRedisState, readWallet, transactionsFor, truncateAllTables } from './support/db';
import { ageOrder, initiateRecharge, seedBalance, seededPlan, waitForOrder } from './support/recharge';

const BALANCE = 1_000_000; // ₹10,000 in paise

/** M11.3: payment results appear on the notifications page, and only their owner can read or mark them. */
describe('Notifications page', () => {
  let app: NestFastifyApplication;
  let user: LoggedInUser;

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
    user = await loginAs(app);
    await seedBalance(app, user.userId, BALANCE);
  });
  afterEach(() => jest.restoreAllMocks());

  const get = (url: string, as = user) => app.inject({ method: 'GET', url, headers: authHeader(as.accessToken) });
  const post = (url: string, payload: object, as = user) =>
    app.inject({ method: 'POST', url, headers: authHeader(as.accessToken), payload });

  const list = async (as = user): Promise<InboxItem[]> => (await get('/notifications', as)).json().items;
  const unread = async (as = user): Promise<number> => (await get('/notifications/unread-count', as)).json().unread;

  /** They are written just after the payment, so wait for them. */
  async function waitForItems(count: number): Promise<InboxItem[]> {
    const deadline = Date.now() + 8_000;
    let items = await list();
    while (items.length < count && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      items = await list();
    }
    expect(items).toHaveLength(count);
    return items;
  }

  const recharge = async (mobileNumber: string): Promise<string> => {
    const reply = await initiateRecharge(app, user.accessToken, { mobileNumber, plan: await seededPlan(app, 239) });
    expect(reply.statusCode).toBe(201);
    return reply.json().orderId;
  };

  const add = (title: string, userId = user.userId) =>
    app.get(InboxService).add({ userId, category: NotificationCategory.WALLET, title, content: title });

  describe('payment results', () => {
    it('a successful recharge', async () => {
      const orderId = await recharge('9876543211');
      expect(await waitForItems(1)).toEqual([
        {
          id: expect.any(String),
          category: 'recharge',
          title: 'Recharge successful',
          content: '₹239.00 recharge for 9876543211 is done.',
          order: { id: orderId, serviceType: 'MOBILE_RECHARGE' },
          isRead: false,
          createdAt: expect.any(String),
        },
      ]);
    });

    it('a failed recharge says the money is back, and it is', async () => {
      await recharge('9876543212');
      const [item] = await waitForItems(1);
      expect(item).toMatchObject({ title: 'Recharge failed', content: 'Your ₹239.00 is back in your wallet.' });
      expect(await readWallet(app, user.userId)).toMatchObject({ balance: BALANCE, heldBalance: 0 });
    });

    it('a recharge still waiting says nothing', async () => {
      const orderId = await recharge('9876543213');
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
      expect(await list()).toEqual([]);
    });

    it('a bill names the company, never the customer number', async () => {
      await seedBillServices(app);
      const customerNumber = '1234567891';
      const billerId = (await billerByCode(app, 'DEMO_ELEC_NORTH')).id;
      const quote = (
        await post('/bills/fetch', { service: 'electricity', billerId, inputs: { customerNumber } })
      ).json();
      await post('/bills/pay', { quoteId: quote.quoteId, amount: quote.amount, clientRequestId: randomUUID() });

      const [item] = await waitForItems(1);
      expect(item).toMatchObject({ title: 'Bill paid', order: { serviceSlug: 'electricity' } });
      expect(item.content).toContain('Demo North Power');
      expect(item.content).not.toContain(customerNumber);
    });

    it('a recharge settled by staff', async () => {
      const orderId = await recharge('9876543215'); // the provider never answers
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
      await ageOrder(app, orderId);
      await app.get(ServiceOrderScheduler).expireStaleOrders(); // parks it
      const maker = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
      const checker = await cmsLogin(app, (await createCmsUser(app, CMSRole.ADMIN)).email);
      const asked = await app.inject({
        method: 'POST',
        url: '/cms/money-actions',
        headers: cmsAuth(maker),
        payload: {
          kind: 'recharge_force_failed',
          targetId: orderId,
          reason: 'Provider portal says failed',
          requestKey: randomUUID(),
        },
      });
      expect(await list()).toEqual([]);

      const approved = await app.inject({
        method: 'POST',
        url: `/cms/money-actions/${asked.json().id}/approve`,
        headers: cmsAuth(checker),
        payload: {},
      });
      expect(approved.json().status).toBe('executed');
      expect((await waitForItems(1))[0].title).toBe('Recharge failed');
    });

    it('a top-up that fails, then succeeds: one of each, also when the events are repeated', async () => {
      const topup = await post('/wallet/topup-initiate', { amount: 500, clientRequestId: randomUUID() });
      const { gatewayOrderId } = topup.json();
      for (const status of ['failed', 'failed', 'success', 'success']) await sendWebhook(gatewayOrderId, status);

      const items = await waitForItems(2);
      expect(items.map((item) => item.title).sort()).toEqual(['Adding money failed', 'Money added']);
      expect((await transactionsFor(app, user.userId)).map((t) => t.description).sort()).toEqual([
        'Adding money failed',
        'Money added to wallet',
      ]);
    });

    it('a top-up refunded by the gateway before it was credited', async () => {
      const topup = await post('/wallet/topup-initiate', { amount: 500, clientRequestId: randomUUID() });
      await sendWebhook(topup.json().gatewayOrderId, 'refunded');
      expect((await waitForItems(1))[0]).toMatchObject({
        title: 'Payment refunded',
        content: '₹500.00 was refunded to your original payment method.',
      });
    });

    it('a recharge that never reached a provider', async () => {
      const providers = app.get(ProviderFactory);
      jest.spyOn(providers, 'canTakeNewOrders').mockReturnValue(true);
      jest.spyOn(providers, 'forNewOrder').mockReturnValue(undefined);
      await recharge('9876543211');
      expect((await waitForItems(1))[0].title).toBe('Recharge failed');
      expect(await readWallet(app, user.userId)).toMatchObject({ balance: BALANCE, heldBalance: 0 });
    });

    it('a notification that cannot be saved does not change the payment', async () => {
      const add = jest.spyOn(app.get(InboxService), 'add').mockRejectedValue(new Error('no database'));
      const orderId = await recharge('9876543211');
      await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.SUCCESS);
      while (!add.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await readWallet(app, user.userId)).toMatchObject({ balance: BALANCE - 23_900, heldBalance: 0 });
    });
  });

  describe('reading', () => {
    it('marks what the user has seen, and leaves what came later unread', async () => {
      await add('first');
      await add('second');
      const seen = await list();
      expect(seen.map((item) => item.title)).toEqual(['second', 'first']);
      await add('third');

      const reply = await post('/notifications/read', { upToId: seen[0].id });
      expect([reply.statusCode, reply.json()]).toEqual([200, { unread: 1 }]);
      expect((await list()).map((item) => [item.title, item.isRead])).toEqual([
        ['third', false],
        ['second', true],
        ['first', true],
      ]);
    });

    it('pages, newest first', async () => {
      for (const title of ['1', '2', '3']) await add(title);
      const page = (await get('/notifications?page=2&limit=2')).json();
      expect(page).toMatchObject({ totalItems: 3, totalPages: 2, morePages: false });
      expect(page.items.map((item: InboxItem) => item.title)).toEqual(['1']);
    });

    it("another user can neither see them nor mark them, not even with this user's id", async () => {
      await add('private');
      const [{ id }] = await list();
      const stranger = await loginAs(app);
      await add('theirs', stranger.userId);

      expect((await list(stranger)).map((item) => item.title)).toEqual(['theirs']);
      expect((await post('/notifications/read', { upToId: id }, stranger)).json()).toEqual({ unread: 1 });
      expect(await unread()).toBe(1);
      expect(await unread(stranger)).toBe(1);
    });

    it('needs a sign-in and a valid id', async () => {
      for (const url of ['/notifications', '/notifications/unread-count']) {
        expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
      }
      expect((await post('/notifications/read', { upToId: 'x' })).statusCode).toBe(422);
    });
  });

  async function sendWebhook(orderId: string, status: string): Promise<void> {
    const body = JSON.stringify({
      event: `payment.${status}`,
      data: { orderId, paymentId: 'pay_1', amount: 50_000, status },
    });
    const timestamp = String(Date.now());
    const eventId = randomUUID();
    const signature = createHmac('sha256', TEST_ENV.DEMO_WEBHOOK_SECRET)
      .update(`${timestamp}.${eventId}.${body}`)
      .digest('hex');
    const reply = await app.inject({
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
    expect(reply.statusCode).toBe(201);
  }
});
