import { AppConfigService } from '@configuration/app';
import { getAppConfigFromEnv } from '@configuration/app/configuration';
import { IntegrationsConfigService } from '@configuration/integrations';
import { HttpRequest } from '@http-request';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OTP } from '@modules/database/entities/otp.entity';
import { PlansSyncService } from '@modules/mobile-plans/plans-sync.service';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { DemoProvider } from '@modules/provider/providers/demo.provider';
import { RechargeProviderSettingsService } from '@modules/provider/recharge-provider-settings.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OPERATOR_CODE_MAP, STATE_TO_CIRCLE } from '@shared/constants';
import { spawnSync } from 'child_process';
import { resolve } from 'path';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { clearRedisState, dataSourceOf, truncateAllTables } from './support/db';

/** What must be true before real customers: who may call the API, the clock, and the outside services. */
describe('Launch safety', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });

  afterEach(() => jest.restoreAllMocks());

  /** Answers every outgoing vendor call; nothing leaves the machine. */
  const vendorAnswers = (reply: { success: boolean; status?: number; body?: unknown }) =>
    jest.spyOn(HttpRequest, 'execute').mockResolvedValue({ status: reply.success ? 200 : 500, ...reply } as never);

  describe('Only our own sites may call the API (M12.3)', () => {
    const preflight = (origin: string) =>
      app.inject({
        method: 'OPTIONS',
        url: '/auth/request-otp',
        headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
      });

    it.each([
      ['the web app (FE_BASE_URL)', 'http://localhost:3001'],
      ['a site in CORS_ORIGINS', 'https://admin.onepe.test'],
      ['the Android app', 'https://localhost'],
      ['the iOS app', 'capacitor://localhost'],
    ])('allows %s', async (_, origin) => {
      const res = await preflight(origin);
      expect(res.statusCode).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect((await app.inject({ method: 'GET', url: '/health', headers: { origin } })).statusCode).toBe(200);
    });

    it.each([
      'https://evil.example',
      'http://localhost:3001.evil.example',
      'https://admin.onepe.test.evil.example',
      'http://admin.onepe.test', // right name, no TLS
      'null', // sandboxed frames and local files
      'not a url',
    ])('refuses %s before any route runs', async (origin) => {
      const asked = await preflight(origin);
      // No permission in the answer, so the browser never sends the real request...
      expect(asked.headers['access-control-allow-origin']).toBeUndefined();

      const res = await app.inject({
        method: 'POST',
        url: '/auth/request-otp',
        headers: { origin },
        payload: { phone: '+919876543210', type: 'phone_verification' },
      });
      expect(res.statusCode).toBe(403); // ...and one sent all the same is refused
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      const [{ n }] = await dataSourceOf(app).query('SELECT count(*)::int AS n FROM users');
      expect(n).toBe(0);
    });

    it('lets our own sites use every method the API has', async () => {
      const { headers } = await preflight('http://localhost:3001');
      expect(String(headers['access-control-allow-methods']).split(/,\s*/)).toEqual(
        expect.arrayContaining(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      );
    });

    it('allows any port on this machine in development, and only there', async () => {
      const allowedFor = async (origin: string) => (await preflight(origin)).headers['access-control-allow-origin'];
      expect(await allowedFor('http://localhost:5555')).toBeUndefined();

      jest.spyOn(app.get(AppConfigService), 'env', 'get').mockReturnValue('development');
      expect(await allowedFor('http://localhost:5555')).toBe('http://localhost:5555');
      expect(await allowedFor('http://localhost.evil.example')).toBeUndefined();
      expect(await allowedFor('http://localhost:5555.evil.example')).toBeUndefined();
    });

    it('allows a page on the API’s own address, and calls that come from no web page', async () => {
      const same = await app.inject({
        method: 'GET',
        url: '/health',
        headers: { host: 'api.onepe.test', origin: 'https://api.onepe.test' },
      });
      expect(same.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    });

    it('a misspelt CORS_ORIGINS stops the server instead of locking people out', () => {
      const before = process.env.CORS_ORIGINS;
      try {
        for (const value of ['admin.onepe.test', '*', 'ftp://x.test']) {
          process.env.CORS_ORIGINS = value;
          expect(getAppConfigFromEnv).toThrow(/CORS_ORIGINS/);
        }
        process.env.CORS_ORIGINS = ' https://a.test/ , https://b.test:8443/path ';
        expect(getAppConfigFromEnv().corsOrigins).toEqual([
          'http://localhost:3001',
          'https://a.test',
          'https://b.test:8443',
        ]);
      } finally {
        process.env.CORS_ORIGINS = before;
      }
    });
  });

  it('the server runs on UTC even when the machine is set to India time', () => {
    const result = spawnSync(
      process.execPath,
      [
        '-r',
        'ts-node/register/transpile-only',
        '-e',
        "require('./src/bootstrap/require-utc'); console.log(new Date(0).getHours())",
      ],
      {
        cwd: resolve(__dirname, '../..'),
        env: { ...process.env, TZ: 'Asia/Kolkata' },
        encoding: 'utf8',
        timeout: 60_000,
      },
    );
    expect(result.stdout.trim()).toBe('0'); // 5 without the guard
  });

  it('database sessions use UTC', async () => {
    const [row] = await dataSourceOf(app).query('SHOW timezone');
    expect(row.TimeZone).toBe('UTC');
  });

  describe('The demo recharge provider exists only in development and tests', () => {
    const factoryIn = async (env: string) => {
      const factory = new ProviderFactory(
        { debug: jest.fn(), error: jest.fn() } as never,
        app.get(DemoProvider),
        { getLeaderId: async (ids: string[]) => ids[0] } as never,
        { start: jest.fn(), all: () => app.get(RechargeProviderSettingsService).all() } as never,
        { env } as AppConfigService,
      );
      await factory.onModuleInit();
      return factory;
    };

    it.each(['production', 'prod', 'staging', ''])(
      'NODE_ENV=%p: no provider, so no recharge can start',
      async (env) => {
        const factory = await factoryIn(env);
        expect(factory.getAll()).toEqual([]);
        expect(factory.canTakeNewOrders()).toBe(false);
        await expect(factory.refreshLeader()).resolves.toBeUndefined();
      },
    );

    it.each(['development', 'test'])('NODE_ENV=%p: available', async (env) => {
      expect((await factoryIn(env)).canTakeNewOrders()).toBe(true);
    });
  });

  describe('Login codes by SMS', () => {
    const PHONE = '+919876500001';
    const askForCode = (phone = PHONE) =>
      app.inject({ method: 'POST', url: '/auth/request-otp', payload: { phone, type: 'phone_verification' } });
    const signIn = (otp: string) =>
      app.inject({ method: 'POST', url: '/auth/verify-mobile-otp', payload: { phone: PHONE, otp } });

    /** As in production: no fixed code, Twilio keys set. */
    function live(smsDailyLimit = 100) {
      jest.spyOn(app.get(AppConfigService), 'otpDevBypass', 'get').mockReturnValue(false);
      jest.spyOn(app.get(AppConfigService), 'smsDailyLimit', 'get').mockReturnValue(smsDailyLimit);
      jest
        .spyOn(app.get(IntegrationsConfigService), 'twilio', 'get')
        .mockReturnValue({ accountSid: 'AC1', authToken: 'token', from: '+15550001111', messagingServiceSid: '' });
      const send = vendorAnswers({ success: true, body: { sid: 'SM1' } });
      const texts = () => send.mock.calls.map(([request]) => new URLSearchParams(request.body as string));
      return { send, texts, lastCode: () => /^\d{6}/.exec(texts().at(-1).get('Body'))[0] };
    }

    beforeEach(() =>
      dataSourceOf(app)
        .query('SELECT 1')
        .then(() => clearSmsCount()),
    );
    const clearSmsCount = async () => {
      const { redis } = app.get(PlansSyncService)['cacheService'];
      await redis.del(`sms:sent:${new Date().toISOString().slice(0, 10)}`);
    };

    it('texts a random code that signs in once, and stores only its hash', async () => {
      const { send, texts, lastCode } = live();
      const res = await askForCode();
      expect(res.statusCode).toBe(200);

      const [request] = send.mock.calls[0];
      expect(request.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
      expect(texts()[0].get('To')).toBe(PHONE);
      const code = lastCode();
      expect(res.body).not.toContain(code);
      const [stored] = await dataSourceOf(app).getRepository(OTP).find();
      expect(stored.code).toMatch(/^[0-9a-f]{64}$/);

      expect((await signIn(code === '111111' ? '222222' : '111111')).statusCode).toBe(400);
      const [a, b] = await Promise.all([signIn(code), signIn(code)]);
      expect([a.statusCode, b.statusCode].filter((s) => s < 300)).toHaveLength(1);
    });

    it('guesses sent all at once still get only five tries', async () => {
      const { lastCode } = live();
      await askForCode();
      const wrong = lastCode() === '111111' ? '222222' : '111111';
      const replies = await Promise.all(Array.from({ length: 9 }, () => signIn(wrong)));
      expect(replies.every((r) => r.statusCode >= 400)).toBe(true);
      // The stored count, not the replies: a guess that comes after the code is used up also reads "Invalid OTP".
      const [{ attempts, used }] = await dataSourceOf(app).query(
        `SELECT attempts, used FROM otps ORDER BY "createdAt" DESC LIMIT 1`,
      );
      expect({ attempts, used }).toEqual({ attempts: 5, used: true });
      expect((await signIn(lastCode())).statusCode).toBeGreaterThanOrEqual(400);
    });

    it('says so when the code could not be sent, or SMS is not set up', async () => {
      live();
      vendorAnswers({ success: false, body: { code: 21608 } });
      const failed = await askForCode();
      expect(failed.statusCode).toBe(503);
      expect(failed.json().message).toMatch(/couldn't send your code/);

      jest
        .spyOn(app.get(IntegrationsConfigService), 'twilio', 'get')
        .mockReturnValue({ accountSid: '', authToken: '', from: '', messagingServiceSid: '' });
      expect((await askForCode()).statusCode).toBe(503);
    });

    it('stops at the daily limit, and never texts a number outside India', async () => {
      const { send } = live(1);
      expect((await askForCode()).statusCode).toBe(200);
      expect((await askForCode('+919876500002')).statusCode).toBe(503);
      expect((await askForCode('+14155550100')).statusCode).toBe(422);
      expect((await askForCode('+91 98765 00001')).statusCode).toBe(422);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('ten codes a day per number', async () => {
      const { send } = live();
      await dataSourceOf(app).query(
        `INSERT INTO otps (identifier, code, "expiresAt") SELECT $1, 'x', now() FROM generate_series(1, 10)`,
        [PHONE],
      );
      expect((await askForCode()).statusCode).toBe(429);
      expect(send).not.toHaveBeenCalled();
    });
  });

  describe('Plans from a real provider', () => {
    const DELHI = { operatorId: 'AIRTEL', circleId: 'DELHI' };
    const plan = (id: number, amount: unknown) => ({
      id,
      amount,
      planName: `Plan ${id}`,
      planDescription: 'd',
      planType: 19,
      isPopular: 0,
    });
    const provider = (plans: unknown[]) => vendorAnswers({ success: true, body: { plans } });
    const sync = () => app.get(PlansSyncService).syncByCode(DELHI.operatorId, DELHI.circleId);
    const stored = () =>
      dataSourceOf(app)
        .getRepository(MobilePlan)
        .find({ where: DELHI, order: { providerPlanId: 'ASC' } });
    const shown = async (accessToken: string) => {
      const query = 'operatorId=AIRTEL&circleId=DELHI';
      const get = async (path: string) =>
        (await app.inject({ method: 'GET', url: `${path}?${query}`, headers: authHeader(accessToken) })).json();
      const grouped: Record<string, { amount: string }[]> = await get('/plans/categories');
      return {
        list: (await get('/plans')).map((p: { amount: string }) => Number(p.amount)),
        grouped: Object.values(grouped).flatMap((plans) => plans.map((p) => Number(p.amount))),
      };
    };

    beforeEach(() => {
      jest
        .spyOn(app.get(IntegrationsConfigService), 'plansApi', 'get')
        .mockReturnValue({ url: 'https://plans.test', key: 'k' });
    });
    afterEach(() => dataSourceOf(app).getRepository(MobilePlan).delete(DELHI));

    it('new prices and withdrawn plans reach both lists, and a plan keeps its id', async () => {
      const { accessToken } = await loginAs(app);
      provider([plan(1, 199), plan(2, 299), plan(2, 299), plan(3, 0), plan(4, 'free'), { amount: 5 }]);
      expect(await sync()).toBe(2);
      const [first] = await stored();
      expect(await shown(accessToken)).toEqual({ list: [199, 299], grouped: [199, 299] });

      provider([plan(1, 219)]);
      await sync();
      expect(await shown(accessToken)).toEqual({ list: [219], grouped: [219] });
      expect((await stored()).map((p) => p.isActive)).toEqual([true, false]);
      expect((await stored())[0].id).toBe(first.id);

      provider([plan(1, 219), plan(2, 309)]); // back on sale
      await sync();
      expect((await shown(accessToken)).list).toEqual([219, 309]);
    });

    it('withdraws the sample plans once real ones arrive, and never un-hides what staff hid', async () => {
      const repo = dataSourceOf(app).getRepository(MobilePlan);
      const sample = { ...DELHI, amount: 1, description: 's', planCategory: 'c', syncedAt: new Date() };
      await repo.insert(sample);
      provider([plan(1, 199)]);
      await sync();
      await repo.update({ ...DELHI, providerPlanId: '1' }, { hiddenAt: new Date() });
      await sync();
      const { accessToken } = await loginAs(app);
      expect((await shown(accessToken)).list).toEqual([]);
      expect(await repo.countBy({ ...DELHI, isActive: true })).toBe(1);
    });

    it.each([
      ['an error', { success: false, body: undefined }],
      ['an answer without plans', { success: true, body: { message: 'quota over' } }],
    ])('keeps yesterday’s plans after %s', async (_, reply) => {
      provider([plan(1, 199)]);
      await sync();
      vendorAnswers(reply);
      await expect(sync()).rejects.toThrow(/Plans provider answered/);
      expect((await stored()).map((p) => p.isActive)).toEqual([true]);
    });

    it('an empty list changes nothing', async () => {
      provider([plan(1, 199)]);
      await sync();
      provider([]);
      expect(await sync()).toBe(0);
      expect((await stored()).map((p) => p.isActive)).toEqual([true]);
    });

    it('asks the provider once for a circle without plans, not once per visit', async () => {
      const { accessToken } = await loginAs(app);
      const call = provider([]);
      await shown(accessToken);
      await shown(accessToken);
      expect(call).toHaveBeenCalledTimes(1);
    });
  });

  describe('Operator lookup', () => {
    const look = async (number = '9876543211') => {
      const { accessToken } = await loginAs(app);
      return app.inject({
        method: 'GET',
        url: `/services/mobile-recharge/operator?number=${number}`,
        headers: authHeader(accessToken),
      });
    };
    const connected = () =>
      jest
        .spyOn(app.get(IntegrationsConfigService), 'operatorLookup', 'get')
        .mockReturnValue({ url: 'https://lookup.test', key: 'k' });
    afterEach(async () => {
      await app.get(PlansSyncService)['cacheService'].delCache('operator:9876543211');
    });

    it('returns what the provider says and asks once per number', async () => {
      connected();
      const call = vendorAnswers({
        success: true,
        body: { code: 'VF', opearor: 'Vodafone', state: 'HIMACHAL PRADESH', type: 'PREPAID' },
      });
      expect((await look()).json()).toMatchObject({ operatorId: 'VI', circle: 'HIMACHAL', fromCache: false });
      expect((await look()).json()).toMatchObject({ operatorId: 'VI', fromCache: true });
      expect(call).toHaveBeenCalledTimes(1);
    });

    it('never guesses: a failed lookup, or none connected in production, is an error', async () => {
      connected();
      vendorAnswers({ success: false });
      expect((await look()).statusCode).toBe(503);

      jest.restoreAllMocks();
      jest.spyOn(app.get(AppConfigService), 'env', 'get').mockReturnValue('production');
      expect((await look()).statusCode).toBe(503);
    });

    it('every circle and operator it can return has plans in our tables', async () => {
      const rows: { operatorId: string; circleId: string }[] = await dataSourceOf(app).query(
        'SELECT "operatorId", "circleId" FROM operator_circles',
      );
      const circles = new Set(rows.map((r) => r.circleId));
      expect(Object.values(STATE_TO_CIRCLE).filter((c) => !circles.has(c))).toEqual([]);
      const operators = new Set(rows.map((r) => r.operatorId));
      const closedDown = ['MTS', 'TATA_DOCOMO'];
      expect(Object.values(OPERATOR_CODE_MAP).filter((o) => !operators.has(o) && !closedDown.includes(o))).toEqual([]);
    });
  });
});
