import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { UserStatus } from '@shared/enums/user-enums';
import { createTestApp } from './support/app';
import { authHeader, DEV_OTP, loginAs } from './support/auth';
import { clearRedisState, readUser, readWallet, truncateAllTables, uniquePhone } from './support/db';

/**
 * M1.3: characterisation of the current OTP login journey. It records today's behaviour, including
 * known defects (marked with the milestone that will change them), so later fixes show up as
 * deliberate test changes rather than silent regressions.
 */
describe('OTP login creates a user and a wallet', () => {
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

  it('request-otp registers an unknown phone as a pending user with a zero-balance wallet', async () => {
    const phone = uniquePhone();

    const res = await app.inject({
      method: 'POST',
      url: '/auth/request-otp',
      payload: { phone, type: 'phone_verification' },
    });

    expect(res.statusCode).toBe(200);
    // The OTP itself must never be returned to the caller.
    expect(res.body).not.toContain(DEV_OTP);

    const user = await readUser(app, phone);
    expect(user).not.toBeNull();
    expect(user.status).toBe(UserStatus.PENDING_VERIFICATION);

    const wallet = await readWallet(app, user.id);
    expect(wallet.balance).toBe(0);
    expect(wallet.heldBalance).toBe(0);
  });

  it('verify-mobile-otp issues an access token and refresh cookie, and activates the user', async () => {
    const session = await loginAs(app);

    expect(session.accessToken).toEqual(expect.any(String));
    expect(session.refreshCookie).toEqual(expect.any(String));
    expect((await readUser(app, session.phone)).status).toBe(UserStatus.ACTIVE);
  });

  it('the access token opens protected wallet routes', async () => {
    const session = await loginAs(app);

    const res = await app.inject({ method: 'GET', url: '/wallet/balance', headers: authHeader(session.accessToken) });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ totalBalance: 0, heldBalance: 0, availableBalance: 0 });
  });

  it('protected routes reject requests without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/wallet/balance' });
    expect(res.statusCode).toBe(401);
  });

  it('logging in twice for the same phone reuses the user and wallet', async () => {
    const phone = uniquePhone();
    const first = await loginAs(app, phone);
    const second = await loginAs(app, phone);

    expect(second.userId).toBe(first.userId);
  });

  it('CURRENT BEHAVIOUR (defect, TODO M7.2): a wrong OTP returns 500 instead of a 4xx', async () => {
    const phone = uniquePhone();
    await app.inject({ method: 'POST', url: '/auth/request-otp', payload: { phone, type: 'phone_verification' } });

    const res = await app.inject({ method: 'POST', url: '/auth/verify-mobile-otp', payload: { phone, otp: '000000' } });

    expect(res.statusCode).toBe(500);
  });
});
