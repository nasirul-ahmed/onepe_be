import { CmsTokenService } from '@modules/cms/cms-token.service';
import { SecretBox } from '@modules/cms/secret-box';
import { base32Decode, base32Encode, timeStep, totpCode, verifyTotp } from '@modules/cms/totp';
import { CMSUser } from '@modules/database/entities/cms-user.entity';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants';
import { CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import {
  CMS_PASSWORD,
  CMS_REFRESH_COOKIE,
  cmsAuth,
  cmsLogin,
  createCmsUser,
  forgetCmsSecrets,
  nextTotpCode,
} from './support/cms';
import { clearRedisState, dataSourceOf, truncateAllTables } from './support/db';

/** Phase B: CMS sign-in (password + TOTP), sessions, lockout, and isolation from customer auth. */
describe('CMS auth', () => {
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
    forgetCmsSecrets();
  });

  const users = () => dataSourceOf(app).getRepository(CMSUser);
  const auditActions = async (): Promise<string[]> =>
    (await dataSourceOf(app).query(`SELECT action FROM cms_audit_log ORDER BY "createdAt", id`)).map(
      (r: { action: string }) => r.action,
    );

  describe('building blocks', () => {
    it('TOTP matches the RFC 6238 SHA-1 test vectors', () => {
      const secret = Buffer.from('12345678901234567890', 'ascii');
      const vectors: [number, string][] = [
        [59, '94287082'],
        [1111111109, '07081804'],
        [1111111111, '14050471'],
        [1234567890, '89005924'],
        [2000000000, '69279037'],
        [20000000000, '65353130'],
      ];
      for (const [seconds, expected] of vectors) {
        expect(totpCode(secret, Math.floor(seconds / 30), 8)).toBe(expected);
      }
    });

    it('base32 round-trips and verifyTotp accepts ±1 step but never a used step', () => {
      const raw = Buffer.from('0123456789abcdefghij');
      expect(base32Decode(base32Encode(raw))).toEqual(raw);

      const secret = base32Encode(raw);
      const now = Date.now();
      const step = timeStep(now);
      const code = totpCode(raw, step);
      expect(verifyTotp(secret, code, null, now)).toBe(step);
      expect(verifyTotp(secret, totpCode(raw, step - 1), null, now)).toBe(step - 1);
      expect(verifyTotp(secret, totpCode(raw, step - 2), null, now)).toBeNull();
      expect(verifyTotp(secret, code, step, now)).toBeNull(); // replay
      expect(verifyTotp(secret, 'abcdef', null, now)).toBeNull();
    });

    it('SecretBox encrypts with authentication and rejects a wrong-sized key', () => {
      const box = new SecretBox(Buffer.alloc(32, 1).toString('base64'));
      const sealed = box.seal('JBSWY3DPEHPK3PXP');
      expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
      expect(box.open(sealed)).toBe('JBSWY3DPEHPK3PXP');

      const parts = sealed.split('.');
      parts[3] = Buffer.from('tampered').toString('base64url');
      expect(() => box.open(parts.join('.'))).toThrow();
      expect(() => new SecretBox(Buffer.alloc(16).toString('base64'))).toThrow(/32 random bytes/);
    });

    it('refuses to start with a short CMS secret or one shared with the app', () => {
      const jwtConfig = { secret: 'app-secret-app-secret-app-secret-xx', refreshSecret: 'r' } as never;
      const cfg = (jwtSecret: string) => ({ jwtSecret, accessValidity: '15m' }) as never;
      expect(() => new CmsTokenService(cfg('short'), jwtConfig)).toThrow(/at least 32/);
      expect(() => new CmsTokenService(cfg('app-secret-app-secret-app-secret-xx'), jwtConfig)).toThrow(/must differ/);
    });
  });

  describe('sign-in', () => {
    it('first sign-in enrols TOTP, starts a session and audits it; the secret is stored encrypted', async () => {
      const admin = await createCmsUser(app);

      const login = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: admin.email.toUpperCase(), password: CMS_PASSWORD },
      });
      expect(login.statusCode).toBe(200);
      expect(login.json().step).toBe('enrol');

      const enrol = await app.inject({
        method: 'POST',
        url: '/cms/auth/totp/enrol',
        payload: { challengeToken: login.json().challengeToken },
      });
      expect(enrol.statusCode).toBe(200);
      const { secret, otpauthUri } = enrol.json();
      expect(otpauthUri).toMatch(/^otpauth:\/\/totp\//);
      expect(otpauthUri).toContain(`secret=${secret}`);

      const stored = await users().findOneByOrFail({ id: admin.id });
      expect(stored.totpSecretEnc).toBeTruthy();
      expect(stored.totpSecretEnc).not.toContain(secret);
      expect(stored.totpEnabledAt).toBeNull(); // not until a code is confirmed

      const verify = await app.inject({
        method: 'POST',
        url: '/cms/auth/totp/verify',
        payload: { challengeToken: login.json().challengeToken, code: await nextTotpCode(app, admin.email, secret) },
      });
      expect(verify.statusCode).toBe(200);
      expect(verify.json().user).toMatchObject({ email: admin.email, role: CMSRole.SUPER_ADMIN, totpEnabled: true });
      expect(JSON.stringify(verify.json())).not.toMatch(/password|totpSecret/);

      const cookie = verify.cookies.find((c) => c.name === CMS_REFRESH_COOKIE);
      expect(cookie).toMatchObject({ httpOnly: true, path: '/cms/auth', sameSite: 'Strict' });
      expect(verify.cookies.find((c) => c.name === 'refreshToken')).toBeUndefined();

      const me = await app.inject({ method: 'GET', url: '/cms/auth/me', headers: cmsAuth(verify.json()) });
      expect(me.statusCode).toBe(200);
      expect(me.json().email).toBe(admin.email);

      expect(await auditActions()).toEqual(['cms_user.create', 'auth.totp_enrolled', 'auth.login']);
    });

    it('later sign-ins ask for a code (no enrolment) and the enrol step is refused', async () => {
      const admin = await createCmsUser(app);
      await cmsLogin(app, admin.email);

      const login = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: admin.email, password: CMS_PASSWORD },
      });
      expect(login.json().step).toBe('verify');
      const enrol = await app.inject({
        method: 'POST',
        url: '/cms/auth/totp/enrol',
        payload: { challengeToken: login.json().challengeToken },
      });
      expect(enrol.statusCode).toBe(400);
      expect(enrol.json().code).toBe(ErrorCodes.CMS_CHALLENGE_INVALID);
    });

    it('a wrong password, an unknown email and a disabled account get the same answer', async () => {
      const admin = await createCmsUser(app);
      const disabled = await createCmsUser(app, CMSRole.ADMIN);
      await users().update({ id: disabled.id }, { status: CMSStatus.INACTIVE });

      const attempts = [
        { email: admin.email, password: 'wrong-password-123' },
        { email: 'nobody@onepe.test', password: CMS_PASSWORD },
        { email: disabled.email, password: CMS_PASSWORD },
      ];
      for (const payload of attempts) {
        const res = await app.inject({ method: 'POST', url: '/cms/auth/login', payload });
        expect(res.statusCode).toBe(400);
        expect(res.json().code).toBe(ErrorCodes.CMS_INVALID_CREDENTIALS);
        expect(res.json().message).toBe('Invalid email or password');
      }
    });

    it('locks the account after 5 wrong passwords, even for the right password', async () => {
      const admin = await createCmsUser(app);
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/cms/auth/login',
          payload: { email: admin.email, password: `wrong-password-${i}` },
        });
        expect(res.statusCode).toBe(400);
      }
      const locked = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: admin.email, password: CMS_PASSWORD },
      });
      expect(locked.statusCode).toBe(429);
      expect(locked.json().code).toBe(ErrorCodes.CMS_ACCOUNT_LOCKED);

      // The lock is time-based: once it has passed, the right password works again.
      await users().update({ id: admin.id }, { lockedUntil: new Date(Date.now() - 1000) });
      await expect(cmsLogin(app, admin.email)).resolves.toBeDefined();
    });

    it('wrong TOTP codes count towards the same lockout', async () => {
      const admin = await createCmsUser(app);
      await cmsLogin(app, admin.email);

      const login = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: admin.email, password: CMS_PASSWORD },
      });
      const { challengeToken } = login.json();
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/cms/auth/totp/verify',
          payload: { challengeToken, code: '000000' },
        });
        expect([400, 429]).toContain(res.statusCode);
      }
      const after = await users().findOneByOrFail({ id: admin.id });
      expect(after.lockedUntil).not.toBeNull();
    });

    it('a TOTP code cannot be replayed', async () => {
      const admin = await createCmsUser(app);
      const first = await cmsLogin(app, admin.email);
      const row = await users().findOneByOrFail({ id: admin.id });
      const usedCode = totpCode(base32Decode(first.secret), Number(row.totpLastStep));

      const login = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: admin.email, password: CMS_PASSWORD },
      });
      const replay = await app.inject({
        method: 'POST',
        url: '/cms/auth/totp/verify',
        payload: { challengeToken: login.json().challengeToken, code: usedCode },
      });
      expect(replay.statusCode).toBe(400);
      expect(replay.json().code).toBe(ErrorCodes.CMS_TOTP_INVALID);
    });

    it('rate-limits sign-in per email', async () => {
      const payload = { email: 'Rate.Limited@onepe.test', password: 'wrong-password-123' };
      for (let i = 0; i < 10; i++) {
        // Case varies: the counter key is normalised, so this cannot be used to dodge the limit.
        const email = i % 2 ? payload.email : payload.email.toLowerCase();
        expect(
          (await app.inject({ method: 'POST', url: '/cms/auth/login', payload: { ...payload, email } })).statusCode,
        ).toBe(400);
      }
      const limited = await app.inject({ method: 'POST', url: '/cms/auth/login', payload });
      expect(limited.statusCode).toBe(429);
    });
  });

  describe('sessions', () => {
    it('refresh rotates the cookie; an old token outside the grace window revokes the session', async () => {
      const admin = await createCmsUser(app);
      const session = await cmsLogin(app, admin.email);

      const refreshed = await app.inject({
        method: 'POST',
        url: '/cms/auth/refresh',
        cookies: { [CMS_REFRESH_COOKIE]: session.refreshToken },
      });
      expect(refreshed.statusCode).toBe(200);
      const rotated = refreshed.cookies.find((c) => c.name === CMS_REFRESH_COOKIE)?.value;
      expect(rotated).toBeTruthy();
      expect(rotated).not.toBe(session.refreshToken);
      expect(refreshed.json().accessToken).toBeTruthy();

      // Move the rotation outside the 30 s grace window, then present the old token: that is reuse.
      await dataSourceOf(app).query(`UPDATE cms_sessions SET "rotatedAt" = now() - interval '1 minute'`);
      const reused = await app.inject({
        method: 'POST',
        url: '/cms/auth/refresh',
        cookies: { [CMS_REFRESH_COOKIE]: session.refreshToken },
      });
      expect(reused.statusCode).toBe(401);

      const [row] = await dataSourceOf(app).query(`SELECT "revokedReason" FROM cms_sessions`);
      expect(row.revokedReason).toBe('reuse_detected');
      const me = await app.inject({ method: 'GET', url: '/cms/auth/me', headers: cmsAuth(refreshed.json()) });
      expect(me.statusCode).toBe(401);
    });

    it('logout ends the session for the access token and the refresh cookie', async () => {
      const admin = await createCmsUser(app);
      const session = await cmsLogin(app, admin.email);

      const out = await app.inject({ method: 'POST', url: '/cms/auth/logout', headers: cmsAuth(session) });
      expect(out.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/cms/auth/me', headers: cmsAuth(session) })).statusCode).toBe(
        401,
      );
      const refresh = await app.inject({
        method: 'POST',
        url: '/cms/auth/refresh',
        cookies: { [CMS_REFRESH_COOKIE]: session.refreshToken },
      });
      expect(refresh.statusCode).toBe(401);
    });

    it('sessions last 8 h idle and 24 h at most, and an expired one is refused', async () => {
      const admin = await createCmsUser(app);
      const session = await cmsLogin(app, admin.email);

      const [row] = await dataSourceOf(app).query(
        `SELECT extract(epoch from "expiresAt" - "createdAt") AS idle, extract(epoch from "absoluteExpiresAt" - "createdAt") AS abs FROM cms_sessions`,
      );
      expect(Math.round(Number(row.idle) / 3600)).toBe(8);
      expect(Math.round(Number(row.abs) / 3600)).toBe(24);

      await dataSourceOf(app).query(`UPDATE cms_sessions SET "expiresAt" = now() - interval '1 second'`);
      expect((await app.inject({ method: 'GET', url: '/cms/auth/me', headers: cmsAuth(session) })).statusCode).toBe(
        401,
      );
    });

    it('suspending an account ends its access on the next request', async () => {
      const admin = await createCmsUser(app);
      const session = await cmsLogin(app, admin.email);
      await users().update({ id: admin.id }, { status: CMSStatus.SUSPENDED });
      expect((await app.inject({ method: 'GET', url: '/cms/auth/me', headers: cmsAuth(session) })).statusCode).toBe(
        401,
      );
    });
  });

  describe('isolation from customer auth', () => {
    it('a customer token is refused on CMS routes, and a CMS token on customer routes', async () => {
      const admin = await createCmsUser(app);
      const cms = await cmsLogin(app, admin.email);
      const customer = await loginAs(app);

      for (const url of ['/cms/auth/me', '/cms/banners', '/cms/users', '/cms/provider-stats']) {
        const res = await app.inject({ method: 'GET', url, headers: authHeader(customer.accessToken) });
        expect(res.statusCode).toBe(401);
      }
      for (const url of ['/wallet/balance', '/user/profile', '/auth/sessions']) {
        const res = await app.inject({ method: 'GET', url, headers: cmsAuth(cms) });
        expect(res.statusCode).toBe(401);
      }
    });

    it('a sign-in challenge token is not an access token', async () => {
      const admin = await createCmsUser(app);
      const login = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: admin.email, password: CMS_PASSWORD },
      });
      const res = await app.inject({
        method: 'GET',
        url: '/cms/auth/me',
        headers: { authorization: `Bearer ${login.json().challengeToken}` },
      });
      expect(res.statusCode).toBe(401);
    });

    it('the old admin routes are gone from the customer API', async () => {
      const customer = await loginAs(app);
      const headers = authHeader(customer.accessToken);
      const removed: [string, string][] = [
        ['POST', '/banners'],
        ['PATCH', '/banners/00000000-0000-0000-0000-000000000000'],
        ['DELETE', '/banners/00000000-0000-0000-0000-000000000000'],
        ['GET', '/banners/stats/summary'],
        ['POST', '/app-services/bulk'],
        ['POST', '/search/add-item'],
        ['GET', '/service-orders/admin/provider-stats'],
      ];
      for (const [method, url] of removed) {
        const res = await app.inject({
          method: method as 'GET',
          url,
          headers,
          payload: method === 'GET' ? undefined : {},
        });
        expect({ method, url, status: res.statusCode }).toEqual({ method, url, status: 404 });
      }
    });
  });
});
