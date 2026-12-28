import { AppServices } from '@modules/app-services/app-services.service';
import { AppService } from '@modules/database/entities/app-service';
import { BillQuote } from '@modules/database/entities/bill-quote.entity';
import { Biller } from '@modules/database/entities/biller.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { DemoProvider } from '@modules/provider/providers/demo.provider';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { BillersService } from '@modules/services/bills/billers.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CMSRole } from '@shared/enums/cms-enums';
import { rupeesToPaise } from '@shared/helpers/money';
import { randomUUID } from 'crypto';
import { createTestApp } from './support/app';
import { authHeader, LoggedInUser, loginAs } from './support/auth';
import { billerByCode, seedBillServices } from './support/catalogue';
import { cmsAuth, cmsLogin, createCmsUser } from './support/cms';
import { clearRedisState, dataSourceOf, ledgerFor, readWallet, transactionsFor, truncateAllTables } from './support/db';
import { initiateRecharge, makeDueForPoll, readOrder, seedBalance, seededPlan, waitForOrder } from './support/recharge';

const BALANCE = 1_000_000; // ₹10,000

/** Last digit of the number: 1 success, 2 failed, 3 pending then success, 5 provider error, 0 no bill. */
const SUCCESS = '1234567891';
const FAILED = '1234567892';
const PENDING = '1234567893';

describe('Bill payments', () => {
  let app: NestFastifyApplication;
  let user: LoggedInUser;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
    await seedBillServices(app);
    user = await loginAs(app);
    await seedBalance(app, user.userId, BALANCE);
  });
  afterEach(() => jest.restoreAllMocks());

  const post = (url: string, payload: object, as = user) =>
    app.inject({ method: 'POST', url, headers: authHeader(as.accessToken), payload });

  const fetchBill = async (customerNumber: string, code = 'DEMO_ELEC_NORTH', service = 'electricity', as = user) =>
    post('/bills/fetch', { service, billerId: (await billerByCode(app, code)).id, inputs: { customerNumber } }, as);

  const quoteFor = async (customerNumber: string, code?: string, service?: string) => {
    const reply = await fetchBill(customerNumber, code, service);
    expect(reply.statusCode).toBe(200);
    return reply.json();
  };

  const pay = (quote: { quoteId: string; amount: number }, extra: object = {}, as = user) =>
    post('/bills/pay', { quoteId: quote.quoteId, amount: quote.amount, clientRequestId: randomUUID(), ...extra }, as);

  const orders = () => dataSourceOf(app).getRepository(ServiceOrder).findBy({ userId: user.userId });
  const isDone = (o: ServiceOrder) => [ServiceOrderStatus.SUCCESS, ServiceOrderStatus.FAILED].includes(o.status);

  async function expectNothingCharged() {
    expect(await readWallet(app, user.userId)).toMatchObject({ balance: BALANCE, heldBalance: 0 });
  }

  it('fetches a bill and pays it from the wallet once', async () => {
    const quote = await quoteFor(SUCCESS);
    expect(quote).toMatchObject({ billerName: 'Demo North Power', amountMode: 'exact', customerNumber: SUCCESS });

    const reply = await pay(quote);
    expect(reply.statusCode).toBe(201);
    const order = await waitForOrder(app, reply.json().orderId, isDone);

    expect(order).toMatchObject({
      status: ServiceOrderStatus.SUCCESS,
      serviceType: ServiceType.ELECTRICITY,
      targetIdentifier: SUCCESS,
      billQuoteId: quote.quoteId,
    });
    const wallet = await readWallet(app, user.userId);
    expect(wallet).toMatchObject({ balance: BALANCE - rupeesToPaise(quote.amount), heldBalance: 0 });

    const status = await app.inject({
      method: 'GET',
      url: `/service-orders/${order.id}`,
      headers: authHeader(user.accessToken),
    });
    expect(status.json()).toMatchObject({
      billerName: 'Demo North Power',
      serviceSlug: 'electricity',
      isTerminal: true,
    });
  });

  it('a failed payment gives the money back', async () => {
    const { orderId } = (await pay(await quoteFor(FAILED))).json();
    expect((await waitForOrder(app, orderId, isDone)).status).toBe(ServiceOrderStatus.FAILED);
    await expectNothingCharged();
  });

  it('a slow answer keeps the money held, then charges once', async () => {
    const quote = await quoteFor(PENDING);
    const { orderId } = (await pay(quote)).json();
    await waitForOrder(app, orderId, (o) => o.status === ServiceOrderStatus.PENDING);
    expect((await readWallet(app, user.userId)).heldBalance).toBe(rupeesToPaise(quote.amount));

    await makeDueForPoll(app, orderId);
    await app.get(ServiceOrderScheduler).pollPendingOrders();
    expect((await readOrder(app, orderId)).status).toBe(ServiceOrderStatus.SUCCESS);
    expect(await readWallet(app, user.userId)).toMatchObject({
      balance: BALANCE - rupeesToPaise(quote.amount),
      heldBalance: 0,
    });
  });

  describe('never pays twice', () => {
    it('the same request eight times at once: one order, one hold, eight equal answers', async () => {
      const quote = await quoteFor(PENDING);
      const clientRequestId = randomUUID();
      const replies = await Promise.all(Array.from({ length: 8 }, () => pay(quote, { clientRequestId })));

      expect(replies.map((r) => r.statusCode)).toEqual(Array(8).fill(201));
      expect(new Set(replies.map((r) => r.json().orderId)).size).toBe(1);
      expect(await orders()).toHaveLength(1);
      const wallet = await readWallet(app, user.userId);
      expect(wallet.heldBalance).toBe(rupeesToPaise(quote.amount));
      expect(await ledgerFor(app, wallet.id)).toHaveLength(1);
    });

    it('one bill confirmed twice as new requests: the second is refused', async () => {
      const quote = await quoteFor(PENDING);
      const replies = await Promise.all([pay(quote), pay(quote), pay(quote)]);
      expect(replies.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
      expect(await orders()).toHaveLength(1);
    });

    it('one bill fetched twice and paid twice at once: the second waits for the first', async () => {
      const [a, b] = [await quoteFor(PENDING), await quoteFor(PENDING)];
      const replies = await Promise.all([pay(a), pay(b)]);
      const refused = replies.find((r) => r.statusCode === 409);
      expect(replies.map((r) => r.statusCode).sort()).toEqual([201, 409]);
      expect(refused?.json().code).toBe(ErrorCodes.BILL_IN_PROGRESS);
      expect((await readWallet(app, user.userId)).heldBalance).toBe(rupeesToPaise(a.amount));
    });

    it('a bill that is already paid is refused, on fetch and with an older quote', async () => {
      const [first, older] = [await quoteFor(SUCCESS), await quoteFor(SUCCESS)];
      await waitForOrder(app, (await pay(first)).json().orderId, isDone);

      expect((await fetchBill(SUCCESS)).json().code).toBe(ErrorCodes.BILL_ALREADY_PAID);
      expect((await pay(older)).json().code).toBe(ErrorCodes.BILL_ALREADY_PAID);
      expect(await orders()).toHaveLength(1);
    });

    it.each([
      ['DEMO_DTH_SKY', 'dth', '12345678901'],
      ['DEMO_ELEC_NORTH', 'electricity', SUCCESS],
    ])('%s: a bill opened before another payment to the same number is out of date', async (code, service, number) => {
      const [first, older] = [await quoteFor(number, code, service), await quoteFor(number, code, service)];
      const amount = first.amount ?? 500;
      await waitForOrder(app, (await pay({ ...first, amount })).json().orderId, isDone);
      expect((await pay({ ...older, amount })).statusCode).toBe(409);
      expect(await orders()).toHaveLength(1);

      if (service !== 'dth') return;
      const fresh = await quoteFor(number, code, service);
      expect((await pay({ ...fresh, amount })).statusCode).toBe(201);
    });

    it('personal details stay out of the wallet ledger; unpaid bills are deleted after a week', async () => {
      const [paid, unpaid] = [await quoteFor(PENDING), await quoteFor(SUCCESS)];
      const { orderId } = (await pay(paid)).json();
      expect((await readOrder(app, orderId)).metadata.customerName).toBe(paid.customerName);
      const wallet = await readWallet(app, user.userId);
      const written = [...(await ledgerFor(app, wallet.id)), ...(await transactionsFor(app, user.userId))];
      expect(JSON.stringify(written)).not.toContain(paid.customerName);

      await dataSourceOf(app).query(`UPDATE bill_quotes SET "createdAt" = now() - interval '8 days'`);
      await app.get(BillersService).deleteUnpaidQuotes();
      const left = await dataSourceOf(app).getRepository(BillQuote).find();
      expect(left.map((q) => q.id)).toEqual([paid.quoteId]);
      expect(unpaid.quoteId).not.toBe(paid.quoteId);
    });

    it('a request id used for another payment is refused', async () => {
      const clientRequestId = randomUUID();
      await pay(await quoteFor(PENDING), { clientRequestId });
      const reply = await pay(await quoteFor(SUCCESS), { clientRequestId });
      expect(reply.statusCode).toBe(409);
      expect(reply.json().code).toBe(ErrorCodes.REQUEST_ID_REUSED);
    });

    it('a repeat still gets its order after the service was switched off', async () => {
      const quote = await quoteFor(PENDING);
      const clientRequestId = randomUUID();
      const { orderId } = (await pay(quote, { clientRequestId })).json();
      await dataSourceOf(app).getRepository(AppService).update({ slug: 'electricity' }, { isActive: false });
      const again = await pay(quote, { clientRequestId });
      expect(again.json().orderId).toBe(orderId);
      expect(again.json().madeAt).toBeDefined();
    });
  });

  describe('charges only what was agreed', () => {
    it('an exact bill can only be paid in full', async () => {
      const quote = await quoteFor(SUCCESS);
      for (const amount of [1, quote.amount - 1, quote.amount + 0.01]) {
        expect((await pay({ ...quote, amount })).statusCode).toBe(422);
      }
      await expectNothingCharged();
    });

    it('DTH takes an amount the user chooses, inside the limits', async () => {
      const quote = await quoteFor('12345678901', 'DEMO_DTH_SKY', 'dth');
      expect(quote).toMatchObject({ amountMode: 'range', amount: null, minAmount: 50 });
      expect((await pay({ ...quote, amount: 49.99 })).statusCode).toBe(422);
      expect((await pay({ ...quote, amount: quote.maxAmount + 1 })).statusCode).toBe(422);

      const { orderId } = (await pay({ ...quote, amount: 250.5 })).json();
      await waitForOrder(app, orderId, isDone);
      expect((await readWallet(app, user.userId)).balance).toBe(BALANCE - 25_050);
    });

    it('an old quote, and a stranger with the quote, are refused', async () => {
      const quote = await quoteFor(SUCCESS);
      const stranger = await loginAs(app);
      await seedBalance(app, stranger.userId, BALANCE);
      expect((await pay(quote, {}, stranger)).statusCode).toBe(409);

      await dataSourceOf(app)
        .getRepository(BillQuote)
        .update(quote.quoteId, { expiresAt: new Date(Date.now() - 1000) });
      expect((await pay(quote)).json().code).toBe(ErrorCodes.BILL_QUOTE_EXPIRED);
      await expectNothingCharged();
    });

    it('a bill read while an earlier payment settles is out of date', async () => {
      const number = '12345678901';
      const first = await quoteFor(number, 'DEMO_DTH_SKY', 'dth');
      const provider = app.get(DemoProvider);
      const readBill = provider.fetchBill.bind(provider);
      jest.spyOn(provider, 'fetchBill').mockImplementationOnce(async (request) => {
        const oldBill = await readBill(request);
        const { orderId } = (await pay({ ...first, amount: 250 })).json();
        await waitForOrder(app, orderId, isDone); // settles before the slow answer arrives
        return oldBill;
      });
      const second = await quoteFor(number, 'DEMO_DTH_SKY', 'dth');

      expect((await pay({ ...second, amount: 250 })).json().code).toBe(ErrorCodes.BILL_QUOTE_EXPIRED);
      expect((await readWallet(app, user.userId)).balance).toBe(BALANCE - 25_000);
    });

    it('not enough balance: refused, and no order is left behind', async () => {
      await seedBalance(app, user.userId, 100);
      const reply = await pay(await quoteFor(SUCCESS));
      expect(reply.json().code).toBe(ErrorCodes.INSUFFICIENT_BALANCE);
      expect(await orders()).toHaveLength(0);
    });
  });

  describe('fetching', () => {
    it('explains a wrong number, no bill, and a company that does not answer', async () => {
      const wrong = await fetchBill('123');
      expect(wrong.statusCode).toBe(422);
      expect(wrong.json().message).toContain('10 digits');
      expect((await fetchBill('1234567890')).json().code).toBe(ErrorCodes.BILL_NOT_FOUND);

      jest.spyOn(app.get(DemoProvider), 'fetchBill').mockRejectedValue(new Error('timeout'));
      const down = await fetchBill(SUCCESS);
      expect(down.statusCode).toBe(503);
      expect(down.json().code).toBe(ErrorCodes.BILL_FETCH_FAILED);
    });

    it('needs sign-in and stops someone trying many numbers', async () => {
      expect((await app.inject({ method: 'GET', url: '/bills/billers?service=electricity' })).statusCode).toBe(401);
      jest.spyOn(app.get(DemoProvider), 'fetchBill').mockResolvedValue({ found: false });
      const replies = await Promise.all(Array.from({ length: 16 }, () => fetchBill('1234567890')));
      expect(replies.filter((r) => r.json().code !== ErrorCodes.BILL_NOT_FOUND)).toHaveLength(1);
    });
  });

  describe('staff control', () => {
    it('a hidden service disappears, and its fetched bills can no longer be paid', async () => {
      const quote = await quoteFor(SUCCESS);
      await createCmsUser(app, CMSRole.EDITOR, 'editor@onepe.test');
      const cms = cmsAuth(await cmsLogin(app, 'editor@onepe.test'));
      const { id } = await dataSourceOf(app).getRepository(AppService).findOneByOrFail({ slug: 'electricity' });
      await app.inject({ method: 'PATCH', url: `/cms/app-services/${id}`, headers: cms, payload: { isActive: false } });

      const { services } = (await app.inject({ method: 'GET', url: '/app-services' })).json();
      expect(services.map((s: AppService) => s.slug)).not.toContain('electricity');
      expect((await pay(quote)).json().code).toBe(ErrorCodes.APP_SERVICE_OFF);
      expect((await fetchBill(SUCCESS)).json().code).toBe(ErrorCodes.APP_SERVICE_OFF);
      await expectNothingCharged();
    });

    it('a service added in the CMS works at once with an existing screen', async () => {
      await createCmsUser(app, CMSRole.EDITOR, 'editor@onepe.test');
      const cms = cmsAuth(await cmsLogin(app, 'editor@onepe.test'));
      const created = await app.inject({
        method: 'POST',
        url: '/cms/app-services',
        headers: cms,
        payload: {
          name: 'Loan EMI',
          slug: 'loans',
          type: 'finance',
          category: 'finance',
          screen: 'bill_payment',
          billerCategory: 'loan-emi',
        },
      });
      expect(created.statusCode).toBe(201);

      const { orderId } = (await pay(await quoteFor(SUCCESS, 'DEMO_LOAN', 'loans'))).json();
      expect(await waitForOrder(app, orderId, isDone)).toMatchObject({
        status: ServiceOrderStatus.SUCCESS,
        serviceType: ServiceType.BILL_PAYMENT,
      });
    });

    it('refuses a bill service without a biller category', async () => {
      await createCmsUser(app, CMSRole.EDITOR, 'editor@onepe.test');
      const reply = await app.inject({
        method: 'POST',
        url: '/cms/app-services',
        headers: cmsAuth(await cmsLogin(app, 'editor@onepe.test')),
        payload: { name: 'Broken', slug: 'broken', type: 'bill', category: 'bill', screen: 'bill_payment' },
      });
      expect(reply.statusCode).toBe(422);
    });

    it('a switched-off company stays off after the next sync, and a dropped one disappears', async () => {
      const biller = await billerByCode(app, 'DEMO_ELEC_NORTH');
      await createCmsUser(app, CMSRole.EDITOR, 'editor@onepe.test');
      const off = await app.inject({
        method: 'PATCH',
        url: `/cms/billers/${biller.id}`,
        headers: cmsAuth(await cmsLogin(app, 'editor@onepe.test')),
        payload: { isActive: false },
      });
      expect(off.statusCode).toBe(200);

      const demo = app.get(DemoProvider);
      const listed = (await demo.listBillers()).filter((b) => b.code !== 'DEMO_ELEC_SOUTH');
      jest.spyOn(demo, 'listBillers').mockResolvedValue(listed);
      await app.get(BillersService).syncAll();

      const names = (await app.get(BillersService).listForSale('electricity')).map((b: Biller) => b.code);
      expect(names).toEqual(['DEMO_ELEC_WEST']);
      expect((await fetchBill(SUCCESS)).json().code).toBe(ErrorCodes.BILLER_UNAVAILABLE);

      // An empty answer is a fault, not "everybody left".
      jest.spyOn(demo, 'listBillers').mockResolvedValue([]);
      await app.get(BillersService).syncAll();
      expect(await app.get(BillersService).listForSale('electricity')).toHaveLength(1);
    });

    it('hiding Mobile Recharge really stops recharges', async () => {
      const services = dataSourceOf(app).getRepository(AppService);
      await services.save(
        services.create({
          slug: 'recharge',
          name: 'R',
          type: 'recharge',
          category: 'recharge',
          screen: 'mobile_recharge',
          isActive: false,
        } as never),
      );
      expect(await app.get(AppServices).isScreenOff('mobile_recharge')).toBe(true);
      const plan = await seededPlan(app, 239);
      const reply = await initiateRecharge(app, user.accessToken, { mobileNumber: '9876543211', plan });
      expect(reply.statusCode).toBe(503);
      await expectNothingCharged();
    });
  });

  it('an order never goes to a provider that cannot handle it', async () => {
    const quote = await quoteFor(SUCCESS);
    jest.spyOn(app.get(DemoProvider), 'handles').mockReturnValue(false);
    expect(app.get(ProviderFactory).canTakeNewOrders(ServiceType.ELECTRICITY)).toBe(false);
    const reply = await pay(quote);
    expect(reply.statusCode).toBe(503);
    await expectNothingCharged();
  });
});
