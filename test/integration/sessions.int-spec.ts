import { REFRESH_TOKEN_COOKIE } from '@modules/auth/refresh-token-cookie';
import { CacheService } from '@modules/cache/cache.service';
import { SessionRevokeReason, UserSession } from '@modules/database/entities/user-session.entity';
import { User } from '@modules/database/entities/user.entity';
import { JWTService } from '@modules/jwt/jwt.service';
import { hashToken } from '@modules/session/session.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants';
import { UserStatus } from '@shared/enums/user-enums';
import { ISession } from '@shared/interfaces/ISession';
import { sign } from 'jsonwebtoken';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { authHeader, DEV_OTP, loginAs } from './support/auth';
import { clearRedisState, dataSourceOf, truncateAllTables, uniquePhone } from './support/db';

const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
const NATIVE = { 'x-client-platform': 'android', 'x-device-id': 'device-a', 'x-app-version': '1.4.0' };

/**
 * Phase A: Postgres sessions with rotating opaque refresh tokens (docs/design-rethink-sessions-cms-config.md).
 * Everything goes through the real HTTP routes; time is moved by editing the session row, never by mocking clocks.
 */
describe('Sessions (Phase A)', () => {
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

  const sessions = () => dataSourceOf(app).getRepository(UserSession);

  const refreshWeb = (cookie?: string) =>
    app.inject({
      method: 'POST',
      url: '/auth/refresh',
      cookies: cookie ? { [REFRESH_TOKEN_COOKIE]: cookie } : {},
    });
  const refreshNative = (token: string, headers: Record<string, string> = NATIVE) =>
    app.inject({ method: 'POST', url: '/auth/refresh', headers, payload: { refreshToken: token } });

  const cookieOf = (res: { cookies: { name: string; value: string }[] }) =>
    res.cookies.find((c) => c.name === REFRESH_TOKEN_COOKIE)?.value;

  const balance = (accessToken: string) =>
    app.inject({ method: 'GET', url: '/wallet/balance', headers: authHeader(accessToken) });

  async function loginNative(phone = uniquePhone(), headers: Record<string, string> = NATIVE) {
    await app.inject({ method: 'POST', url: '/auth/request-otp', payload: { phone, type: 'phone_verification' } });
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-mobile-otp',
      headers,
      payload: { phone, otp: DEV_OTP },
    });
    expect(res.statusCode).toBe(200);
    return { res, body: res.json() as { accessToken: string; refreshToken: string; user: { id: string } } };
  }

  /** Moves the session's last rotation back in time, past the grace window. */
  const ageRotation = (sessionId: string, seconds = 31) =>
    dataSourceOf(app).query(
      `UPDATE user_sessions SET "rotatedAt" = "rotatedAt" - make_interval(secs => $2) WHERE id = $1`,
      [sessionId, seconds],
    );

  describe('rotation', () => {
    it('every refresh returns a new refresh token; the session id and user stay the same', async () => {
      const { userId, accessToken, refreshCookie } = await loginAs(app);

      const res = await refreshWeb(refreshCookie);

      expect(res.statusCode).toBe(200);
      const next = cookieOf(res);
      expect(next).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(next).not.toBe(refreshCookie);
      expect(claimsOf(res.json().access_token)).toMatchObject({
        id: userId,
        sessionId: claimsOf(accessToken).sessionId,
        aud: 'app',
      });
      expect((await balance(res.json().access_token)).statusCode).toBe(200);
    });

    it('stores only a SHA-256 hash of the token, never the token', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);

      const row = await sessions().findOneByOrFail({ id: claimsOf(accessToken).sessionId });

      expect(row.refreshTokenHash).toBe(hashToken(refreshCookie!));
      const raw = JSON.stringify(await dataSourceOf(app).query(`SELECT * FROM user_sessions`));
      expect(raw).not.toContain(refreshCookie);
    });

    it('two concurrent refreshes with the same token both succeed (grace), and the session stays live', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);

      const [a, b] = await Promise.all([refreshWeb(refreshCookie), refreshWeb(refreshCookie)]);

      expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
      const row = await sessions().findOneByOrFail({ id: claimsOf(accessToken).sessionId });
      expect(row.revokedAt).toBeNull();
    });

    it('the previous token works once within the grace window, not twice', async () => {
      const { refreshCookie } = await loginAs(app);

      expect((await refreshWeb(refreshCookie)).statusCode).toBe(200); // rotates: refreshCookie is now "previous"
      expect((await refreshWeb(refreshCookie)).statusCode).toBe(200); // grace: allowed once
      const third = await refreshWeb(refreshCookie); // no longer previous: an unknown token

      expect(third.statusCode).toBe(401);
    });
  });

  describe('reuse detection', () => {
    it('an old token presented after the grace window revokes the whole session', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);
      const sessionId = claimsOf(accessToken).sessionId;
      const rotated = await refreshWeb(refreshCookie);
      const current = cookieOf(rotated)!;
      await ageRotation(sessionId);

      const stolen = await refreshWeb(refreshCookie); // the copy someone kept

      expect(stolen.statusCode).toBe(401);
      expect(stolen.json().code).toBe(ErrorCodes.REFRESH_TOKEN_EXPIRED);
      const row = await sessions().findOneByOrFail({ id: sessionId });
      expect(row.revokedReason).toBe(SessionRevokeReason.REUSE_DETECTED);
      // The legitimate holder is signed out too: the session is gone for both, at once.
      expect((await refreshWeb(current)).statusCode).toBe(401);
      expect((await balance(rotated.json().access_token)).statusCode).toBe(401);
    });
  });

  describe('lifetime', () => {
    it('a refresh slides expiry forward 90 days (never past the 1-year cap)', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);
      const sessionId = claimsOf(accessToken).sessionId;
      await dataSourceOf(app).query(
        `UPDATE user_sessions SET "expiresAt" = now() + interval '1 day', "absoluteExpiresAt" = now() + interval '10 days' WHERE id = $1`,
        [sessionId],
      );

      await refreshWeb(refreshCookie);

      const [{ days }] = await dataSourceOf(app).query(
        `SELECT round(extract(epoch FROM "expiresAt" - now()) / 86400) AS days FROM user_sessions WHERE id = $1`,
        [sessionId],
      );
      expect(Number(days)).toBe(10); // capped by absoluteExpiresAt, not 90
    });

    it('a new session expires in 90 days with a 1-year cap; the web cookie lasts 90 days', async () => {
      const phone = uniquePhone();
      await app.inject({ method: 'POST', url: '/auth/request-otp', payload: { phone, type: 'phone_verification' } });
      const res = await app.inject({
        method: 'POST',
        url: '/auth/verify-mobile-otp',
        payload: { phone, otp: DEV_OTP },
      });

      const cookie = res.cookies.find((c) => c.name === REFRESH_TOKEN_COOKIE)!;
      expect(cookie.maxAge).toBe(90 * 24 * 60 * 60);
      expect(cookie.httpOnly).toBe(true);
      const [{ sliding, absolute }] = await dataSourceOf(app).query(
        `SELECT round(extract(epoch FROM "expiresAt" - now()) / 86400) AS sliding,
                round(extract(epoch FROM "absoluteExpiresAt" - now()) / 86400) AS absolute FROM user_sessions`,
      );
      expect([Number(sliding), Number(absolute)]).toEqual([90, 365]);
    });

    it('an expired session cannot refresh, and its access token stops working', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);
      await dataSourceOf(app).query(`UPDATE user_sessions SET "expiresAt" = now() - interval '1 second'`);

      expect((await refreshWeb(refreshCookie)).statusCode).toBe(401);
      expect((await balance(accessToken)).statusCode).toBe(401);
    });

    it('the access token lasts 15 minutes', async () => {
      const { accessToken } = await loginAs(app);
      const { iat, exp } = claimsOf(accessToken);

      expect(exp - iat).toBe(15 * 60);
    });

    it('an access token without the app audience is rejected', async () => {
      const { accessToken } = await loginAs(app);
      const { id, sessionId, role, phone } = claimsOf(accessToken);
      const noAudience = sign({ id, sessionId, role, phone }, TEST_ENV.JWT_SECRET, { expiresIn: '5m' });

      expect((await balance(noAudience)).statusCode).toBe(401);
    });
  });

  describe('logout', () => {
    it('logout ends this session at once: refresh and the access token both stop working', async () => {
      const { accessToken, refreshCookie } = await loginAs(app);

      const res = await app.inject({ method: 'POST', url: '/auth/logout', headers: authHeader(accessToken) });

      expect(res.statusCode).toBe(200);
      expect((await refreshWeb(refreshCookie)).statusCode).toBe(401);
      expect((await balance(accessToken)).statusCode).toBe(401);
    });

    it('log out all devices ends every session of the user and no one else', async () => {
      const phone = uniquePhone();
      const web = await loginAs(app, phone);
      const phoneApp = await loginNative(phone);
      const someoneElse = await loginAs(app);

      await app.inject({ method: 'POST', url: '/auth/logout-all', headers: authHeader(web.accessToken) });

      expect((await balance(web.accessToken)).statusCode).toBe(401);
      expect((await balance(phoneApp.body.accessToken)).statusCode).toBe(401);
      expect((await refreshNative(phoneApp.body.refreshToken)).statusCode).toBe(401);
      expect((await balance(someoneElse.accessToken)).statusCode).toBe(200);
    });

    it('suspending a user ends their sessions', async () => {
      const { userId, accessToken, refreshCookie } = await loginAs(app);
      await dataSourceOf(app).getRepository(User).update({ id: userId }, { status: UserStatus.SUSPENDED });

      expect((await refreshWeb(refreshCookie)).statusCode).toBe(401);
      expect((await balance(accessToken)).statusCode).toBe(401);
    });
  });

  describe('native transport', () => {
    it('a native login gets the refresh token in the body and no cookie; refresh rotates it in the body', async () => {
      const { res, body } = await loginNative();

      expect(cookieOf(res)).toBeUndefined();
      expect(body.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const refreshed = await refreshNative(body.refreshToken);
      expect(refreshed.statusCode).toBe(200);
      expect(cookieOf(refreshed)).toBeUndefined();
      expect(refreshed.json().refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(refreshed.json().refresh_token).not.toBe(body.refreshToken);
    });

    it('a native refresh never uses the web cookie (the new token would be readable in the body)', async () => {
      const { refreshCookie } = await loginAs(app);

      const res = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: NATIVE,
        cookies: { [REFRESH_TOKEN_COOKIE]: refreshCookie! },
      });

      expect(res.statusCode).toBe(401);
      expect(res.body).not.toMatch(/refresh_token/);
      expect((await refreshWeb(refreshCookie)).statusCode).toBe(200); // the web session itself is untouched
    });

    it('records platform, device id and app version', async () => {
      const { body } = await loginNative();

      const row = await sessions().findOneByOrFail({ id: claimsOf(body.accessToken).sessionId });
      expect(row).toMatchObject({ platform: 'android', deviceId: 'device-a', appVersion: '1.4.0' });
    });

    it('a web login never returns the refresh token in the body', async () => {
      const phone = uniquePhone();
      await app.inject({ method: 'POST', url: '/auth/request-otp', payload: { phone, type: 'phone_verification' } });
      const res = await app.inject({
        method: 'POST',
        url: '/auth/verify-mobile-otp',
        payload: { phone, otp: DEV_OTP },
      });

      expect(res.json().refreshToken).toBeUndefined();
      expect(cookieOf(res)).toBeDefined();
    });
  });

  describe('device list', () => {
    it('lists my live sessions, marks the current one, and shows no secrets', async () => {
      const phone = uniquePhone();
      const web = await loginAs(app, phone);
      await loginNative(phone);

      const res = await app.inject({ method: 'GET', url: '/auth/sessions', headers: authHeader(web.accessToken) });

      expect(res.statusCode).toBe(200);
      const list = res.json() as { id: string; platform: string; current: boolean }[];
      expect(list.map((s) => s.platform).sort()).toEqual(['android', 'web']);
      expect(list.find((s) => s.current)?.id).toBe(claimsOf(web.accessToken).sessionId);
      expect(res.body).not.toMatch(/Hash/i);
    });

    it("signs out another of my devices; another user's session id is 404 and untouched", async () => {
      const phone = uniquePhone();
      const web = await loginAs(app, phone);
      const phoneApp = await loginNative(phone);
      const other = await loginAs(app);
      const del = (id: string) =>
        app.inject({ method: 'DELETE', url: `/auth/sessions/${id}`, headers: authHeader(web.accessToken) });

      expect((await del(claimsOf(phoneApp.body.accessToken).sessionId)).statusCode).toBe(200);
      expect((await balance(phoneApp.body.accessToken)).statusCode).toBe(401);

      expect((await del(claimsOf(other.accessToken).sessionId)).statusCode).toBe(404);
      expect((await balance(other.accessToken)).statusCode).toBe(200);
    });

    it('a login from a new device keeps the other sessions (and only notifies)', async () => {
      const phone = uniquePhone();
      const first = await loginNative(phone, { ...NATIVE, 'x-device-id': 'device-a' });
      await loginNative(phone, { ...NATIVE, 'x-device-id': 'device-b' });

      expect((await balance(first.body.accessToken)).statusCode).toBe(200);
      expect((await refreshNative(first.body.refreshToken)).statusCode).toBe(200);
    });
  });

  describe('legacy sessions (before Phase A)', () => {
    /** A Redis session exactly as the old login wrote it, plus its old-format refresh token and access token. */
    async function legacySession() {
      const { userId } = await loginAs(app);
      const user = await dataSourceOf(app).getRepository(User).findOneByOrFail({ id: userId });
      const sessionId = 'V1StGXR8_Z5jdHi6B-myT'; // nanoid, as generateUUid made them
      const legacy: ISession = {
        userId,
        sessionId,
        role: user.role,
        phone: user.phone,
        tokenVersion: user.tokenVersion,
        createdAt: Date.now(),
        deviceInfo: { fingerprint: 'fp-legacy' },
      };
      await app.get(CacheService).setCache({ key: `session:${userId}:${sessionId}`, data: legacy, expire: 3600 });
      const accessToken = app
        .get(JWTService)
        .generateToken({ id: userId, sessionId, role: user.role, phone: user.phone });
      return { userId, sessionId, accessToken, refreshToken: `${userId}.${sessionId}` };
    }

    it('a live legacy access token still works until its session is upgraded', async () => {
      const { accessToken } = await legacySession();

      expect((await balance(accessToken)).statusCode).toBe(200);
    });

    it('a legacy refresh token is upgraded: same session id, a new opaque token, the Redis session removed', async () => {
      const { userId, sessionId, accessToken, refreshToken } = await legacySession();

      const res = await refreshWeb(refreshToken);

      expect(res.statusCode).toBe(200);
      expect(cookieOf(res)).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(claimsOf(res.json().access_token).sessionId).toBe(sessionId);
      const row = await sessions().findOneByOrFail({ id: sessionId });
      expect(row).toMatchObject({ userId, deviceId: 'fp-legacy', revokedAt: null });
      expect(await app.get(CacheService).getCache(`session:${userId}:${sessionId}`)).toBeFalsy();
      // The access token issued before the deploy keeps working: it names the same session.
      expect((await balance(accessToken)).statusCode).toBe(200);
      // The old-format token is spent.
      expect((await refreshWeb(refreshToken)).statusCode).toBe(401);
      expect((await refreshWeb(cookieOf(res))).statusCode).toBe(200);
    });

    it('a legacy session invalidated by "log out everywhere" is not upgraded', async () => {
      const { userId, refreshToken } = await legacySession();
      await dataSourceOf(app).getRepository(User).increment({ id: userId }, 'tokenVersion', 1);

      expect((await refreshWeb(refreshToken)).statusCode).toBe(401);
      expect(await sessions().count()).toBe(1); // only the session loginAs created
    });
  });
});
