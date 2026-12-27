import { AppConfigService } from '@configuration/app';
import { REFRESH_TOKEN_COOKIE } from '@modules/auth/refresh-token-cookie';
import { DEV_FIXED_OTP, OTPService } from '@modules/auth/services/otp.service';
import { OTP } from '@modules/database/entities/otp.entity';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants';
import { OtpType } from '@shared/enums/otp-type.enum';
import { spawnSync } from 'child_process';
import { resolve } from 'path';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, DEV_OTP, loginAs } from './support/auth';
import { clearRedisState, dataSourceOf, truncateAllTables, uniquePhone } from './support/db';

/** The JWT payload, decoded without verifying (the server verifies; the test only reads the claims). */
const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));

/**
 * M7: OTP errors are client errors, the fixed dev OTP needs an explicit dev-only flag, and /auth/refresh works
 * from the refresh cookie alone.
 */
describe('Auth: OTP errors and token refresh', () => {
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

  const requestOtp = (phone: string) =>
    app.inject({ method: 'POST', url: '/auth/request-otp', payload: { phone, type: 'phone_verification' } });
  const verifyOtp = (phone: string, otp: string) =>
    app.inject({ method: 'POST', url: '/auth/verify-mobile-otp', payload: { phone, otp } });
  const refresh = (cookie?: string, body: Record<string, unknown> = {}) =>
    app.inject({
      method: 'POST',
      url: '/auth/refresh',
      cookies: cookie === undefined ? {} : { [REFRESH_TOKEN_COOKIE]: cookie },
      payload: body,
    });

  describe('OTP verification errors are 4xx, never 500 or 401', () => {
    it('a wrong OTP is 400 OTP_INVALID', async () => {
      const phone = uniquePhone();
      await requestOtp(phone);

      const res = await verifyOtp(phone, '000000');

      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe(ErrorCodes.OTP_INVALID);
    });

    it('verifying without requesting an OTP first is 400 OTP_INVALID', async () => {
      const res = await verifyOtp(uniquePhone(), DEV_OTP);

      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe(ErrorCodes.OTP_INVALID);
    });

    it('an expired OTP is 400 OTP_EXPIRED', async () => {
      const phone = uniquePhone();
      await requestOtp(phone);
      await dataSourceOf(app)
        .getRepository(OTP)
        .update({ identifier: phone }, { expiresAt: new Date(Date.now() - 60_000) });

      const res = await verifyOtp(phone, DEV_OTP);

      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe(ErrorCodes.OTP_EXPIRED);
    });

    it('the 6th attempt is 429 TOO_MANY_OTP_ATTEMPTS and burns the code (even the right one fails after)', async () => {
      const phone = uniquePhone();
      await requestOtp(phone);
      for (let i = 0; i < 5; i++) expect((await verifyOtp(phone, '000000')).statusCode).toBe(400);

      const sixth = await verifyOtp(phone, '000000');
      expect(sixth.statusCode).toBe(429);
      expect(sixth.json().code).toBe(ErrorCodes.TOO_MANY_OTP_ATTEMPTS);

      expect((await verifyOtp(phone, DEV_OTP)).statusCode).toBe(400);
    });
  });

  describe('POST /auth/refresh', () => {
    it('login sets an opaque refresh cookie (Phase A): 256 random bits, nothing readable in it', async () => {
      const { userId, accessToken, refreshCookie } = await loginAs(app);

      expect(refreshCookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(refreshCookie).not.toContain(userId);
      expect(refreshCookie).not.toContain(claimsOf(accessToken).sessionId);
    });

    it('works from the cookie alone and returns a token with id, sessionId, role and phone', async () => {
      const { userId, phone, accessToken, refreshCookie } = await loginAs(app);

      const res = await refresh(refreshCookie);

      expect(res.statusCode).toBe(200);
      const fresh = res.json().access_token as string;
      expect(claimsOf(fresh)).toMatchObject({
        id: userId,
        sessionId: claimsOf(accessToken).sessionId,
        role: expect.any(String),
        phone,
      });
      const balance = await app.inject({ method: 'GET', url: '/wallet/balance', headers: authHeader(fresh) });
      expect(balance.statusCode).toBe(200);
    });

    it('accepts the token in the body for clients without cookies', async () => {
      const { refreshCookie } = await loginAs(app);

      expect((await refresh(undefined, { refreshToken: refreshCookie })).statusCode).toBe(200);
    });

    it.each([
      ['no cookie', undefined],
      ['garbage', 'not-a-token'],
      ['the old format (session id only)', 'V1StGXR8_Z5jdHi6B-myT'],
      ['a forged user id', '00000000-0000-4000-8000-000000000000.V1StGXR8_Z5jdHi6B-myT'],
    ])('rejects %s with 401, never 500', async (_label, cookie) => {
      await loginAs(app);

      const res = await refresh(cookie);

      expect(res.statusCode).toBe(401);
    });

    it("rejects another user's session id under my user id", async () => {
      const me = await loginAs(app);
      const other = await loginAs(app);
      const otherSessionId = other.refreshCookie!.split('.')[1];

      expect((await refresh(`${me.userId}.${otherSessionId}`)).statusCode).toBe(401);
    });

    it('rejects a logged-out session', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);

      const logout = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: authHeader(accessToken),
        cookies: { [REFRESH_TOKEN_COOKIE]: refreshCookie! },
      });
      expect(logout.statusCode).toBe(200);

      const res = await refresh(refreshCookie);
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe(ErrorCodes.REFRESH_TOKEN_EXPIRED);
    });

    it('rejects every session after "log out all devices"', async () => {
      const phone = uniquePhone();
      const first = await loginAs(app, phone);
      const second = await loginAs(app, phone);

      const res = await app.inject({ method: 'POST', url: '/auth/logout-all', headers: authHeader(first.accessToken) });

      expect(res.statusCode).toBe(200);
      expect((await refresh(first.refreshCookie)).statusCode).toBe(401);
      expect((await refresh(second.refreshCookie)).statusCode).toBe(401);
    });
  });
});

describe('OTP dev bypass guard', () => {
  /** An OTPService with stub dependencies; returns it and the code it stored. */
  function otpServiceWith(env: string, otpDevBypass: boolean) {
    const stored: { code?: string } = {};
    const repo = { create: (o: { code: string }) => o, save: async (o: { code: string }) => (stored.code = o.code) };
    const appConfig = { env, otpDevBypass } as unknown as AppConfigService;
    const service = new OTPService(
      { info: jest.fn(), error: jest.fn() } as never,
      {} as never,
      appConfig,
      repo as never,
      { isConfigured: () => true } as never,
      { secret: 'test-secret' } as never,
    );
    return { service, stored };
  }

  it('without the flag, the code is random, not 123456, and only its hash is stored (checked 50 times)', async () => {
    const { service, stored } = otpServiceWith('production', false);
    for (let i = 0; i < 50; i++) {
      const code = await service.generateOTP('+919800000001', OtpType.LOGIN);
      expect(code).toMatch(/^\d{6}$/);
      expect(code).not.toBe(DEV_FIXED_OTP);
      expect(stored.code).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('with the flag in development/test, the fixed dev OTP is used', async () => {
    for (const env of ['development', 'test']) {
      const { service } = otpServiceWith(env, true);
      expect(await service.generateOTP('+919800000001', OtpType.LOGIN)).toBe(DEV_FIXED_OTP);
    }
  });

  it.each(['production', 'prod', 'staging', ''])('refuses the flag when NODE_ENV=%p', (env) => {
    expect(() => otpServiceWith(env, true)).toThrow(/OTP_DEV_BYPASS=true is not allowed/);
  });

  it('the real app refuses to boot with OTP_DEV_BYPASS=true in production', () => {
    const root = resolve(__dirname, '../..');
    const result = spawnSync(
      process.execPath,
      [
        '-r',
        'ts-node/register/transpile-only',
        '-r',
        'tsconfig-paths/register',
        'test/integration/support/boot-probe.ts',
      ],
      {
        cwd: root,
        // Demo payments off, so the OTP guard is the one under test.
        env: { ...process.env, ...TEST_ENV, NODE_ENV: 'production', PAYMENTS_DEMO_ENABLED: 'false' },
        encoding: 'utf8',
        timeout: 90_000,
      },
    );
    expect(result.stdout).toMatch(/BOOT_ERROR: OTP_DEV_BYPASS=true is not allowed when NODE_ENV=production/);
  }, 120_000);
});
