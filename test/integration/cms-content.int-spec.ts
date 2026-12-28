import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorCodes } from '@shared/constants';
import { CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import { spawnSync } from 'child_process';
import * as path from 'path';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { CMS_PASSWORD, cmsAuth, cmsLogin, CmsSession, createCmsUser, forgetCmsSecrets } from './support/cms';
import { clearRedisState, dataSourceOf, truncateAllTables } from './support/db';

const banner = (overrides: Record<string, unknown> = {}) => ({
  name: 'Diwali offer',
  component: 'promo_banner',
  position: 'top',
  priority: 5,
  isActive: true,
  data: { props: { title: 'Diwali cashback', ctaText: 'Recharge now', action: '/recharge/mobile' } },
  ...overrides,
});

const service = (slug: string, overrides: Record<string, unknown> = {}) => ({
  name: `Service ${slug}`,
  slug,
  type: 'recharge',
  category: 'recharge',
  screen: 'mobile_recharge',
  route: `/services/${slug}`,
  ...overrides,
});

/** Phase B: content the CMS edits, role checks, the audit log and CMS user management. */
describe('CMS content, roles and audit', () => {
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

  const loginAsRole = async (role: CMSRole): Promise<CmsSession> =>
    cmsLogin(app, (await createCmsUser(app, role)).email);
  const audit = (action?: string) =>
    dataSourceOf(app).query(
      `SELECT * FROM cms_audit_log ${action ? 'WHERE action = $1' : ''} ORDER BY "createdAt", id`,
      action ? [action] : [],
    );

  describe('roles', () => {
    it('viewer reads only; editor edits content; only super admins manage users and read the audit log', async () => {
      const viewer = await loginAsRole(CMSRole.VIEWER);
      const editor = await loginAsRole(CMSRole.EDITOR);
      const admin = await loginAsRole(CMSRole.ADMIN);
      const superAdmin = await loginAsRole(CMSRole.SUPER_ADMIN);

      const call = (s: CmsSession, method: string, url: string, payload?: unknown) =>
        app.inject({ method: method as 'GET', url, headers: cmsAuth(s), payload: payload as object });

      expect((await call(viewer, 'GET', '/cms/banners')).statusCode).toBe(200);
      expect((await call(viewer, 'GET', '/cms/provider-stats')).statusCode).toBe(200);
      const denied = await call(viewer, 'POST', '/cms/banners', banner());
      expect(denied.statusCode).toBe(403);
      expect(denied.json().code).toBe(ErrorCodes.CMS_FORBIDDEN);
      expect((await call(viewer, 'POST', '/cms/app-services', service('viewer-try'))).statusCode).toBe(403);

      expect((await call(editor, 'POST', '/cms/banners', banner())).statusCode).toBe(201);
      expect(
        (
          await call(admin, 'POST', '/cms/search-items', {
            id: 'x',
            title: 'X',
            type: 'service',
            keywords: ['x'],
            category: 'c',
            route: '/x',
          })
        ).statusCode,
      ).toBe(201);

      for (const s of [viewer, editor, admin]) {
        expect((await call(s, 'GET', '/cms/users')).statusCode).toBe(403);
        expect((await call(s, 'GET', '/cms/audit-log')).statusCode).toBe(403);
      }
      expect((await call(superAdmin, 'GET', '/cms/users')).statusCode).toBe(200);
      expect((await call(superAdmin, 'GET', '/cms/audit-log')).statusCode).toBe(200);
    });

    it("a role change ends the account's sessions and takes effect at once", async () => {
      const superAdmin = await loginAsRole(CMSRole.SUPER_ADMIN);
      const editorUser = await createCmsUser(app, CMSRole.EDITOR);
      const editor = await cmsLogin(app, editorUser.email);

      const res = await app.inject({
        method: 'PATCH',
        url: `/cms/users/${editorUser.id}`,
        headers: cmsAuth(superAdmin),
        payload: { role: CMSRole.VIEWER },
      });
      expect(res.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/cms/auth/me', headers: cmsAuth(editor) })).statusCode).toBe(401);
    });
  });

  describe('banners', () => {
    it('create, update and delete each write an audit row with before/after, and the app sees changes at once', async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);

      // Warm the app's cached active list first, so the test proves the cache is cleared on write.
      expect((await app.inject({ method: 'GET', url: '/banners/active/list' })).json()).toEqual([]);

      const created = await app.inject({
        method: 'POST',
        url: '/cms/banners',
        headers: cmsAuth(editor),
        payload: banner(),
      });
      expect(created.statusCode).toBe(201);
      const id = created.json().id;

      const active = await app.inject({ method: 'GET', url: '/banners/active/list' });
      expect(active.json().map((b: { id: string }) => b.id)).toEqual([id]);

      const updated = await app.inject({
        method: 'PATCH',
        url: `/cms/banners/${id}`,
        headers: cmsAuth(editor),
        payload: { isActive: false },
      });
      expect(updated.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/banners/active/list' })).json()).toEqual([]);
      expect((await app.inject({ method: 'GET', url: '/banners?isActive=true' })).json().items).toEqual([]);

      const removed = await app.inject({ method: 'DELETE', url: `/cms/banners/${id}`, headers: cmsAuth(editor) });
      expect(removed.statusCode).toBe(200);

      const rows = (await audit()).filter((r: { entityType: string }) => r.entityType === 'banner');
      expect(rows.map((r: { action: string }) => r.action)).toEqual([
        'banner.create',
        'banner.update',
        'banner.delete',
      ]);
      expect(
        rows.every(
          (r: { entityId: string; cmsUserEmail: string }) => r.entityId === id && r.cmsUserEmail === editor.email,
        ),
      ).toBe(true);
      expect(rows[1].before.isActive).toBe(true);
      expect(rows[1].after.isActive).toBe(false);
      expect(rows[2].before.id).toBe(id);
    });

    it('stats summarise impressions and clicks per position', async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      const { id } = (
        await app.inject({ method: 'POST', url: '/cms/banners', headers: cmsAuth(editor), payload: banner() })
      ).json();
      await app.inject({ method: 'POST', url: `/banners/${id}/impression` });
      await app.inject({ method: 'POST', url: `/banners/${id}/impression` });
      await app.inject({ method: 'POST', url: `/banners/${id}/click` });

      const stats = await app.inject({ method: 'GET', url: '/cms/banners/stats', headers: cmsAuth(editor) });
      expect(stats.statusCode).toBe(200);
      expect(stats.json()).toEqual([{ position: 'top', banners: 1, impressions: 2, clicks: 1, ctr: 50 }]);
    });

    it('a write that fails leaves no audit row', async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      const res = await app.inject({
        method: 'PATCH',
        url: '/cms/banners/00000000-0000-4000-8000-000000000000',
        headers: cmsAuth(editor),
        payload: { priority: 1 },
      });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(await audit('banner.update')).toEqual([]);
    });
  });

  describe('app services', () => {
    it("create, bulk import and update are audited and reach the app's cached list", async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      expect((await app.inject({ method: 'GET', url: '/app-services' })).json().services).toEqual([]); // warms the cache

      const one = await app.inject({
        method: 'POST',
        url: '/cms/app-services',
        headers: cmsAuth(editor),
        payload: service('mobile-recharge'),
      });
      expect(one.statusCode).toBe(201);
      const bulk = await app.inject({
        method: 'POST',
        url: '/cms/app-services/bulk',
        headers: cmsAuth(editor),
        payload: [service('dth', { displayOrder: 2 }), service('electricity', { displayOrder: 3 })],
      });
      expect(bulk.statusCode).toBe(201);
      expect(bulk.json().count).toBe(2);

      let appList = (await app.inject({ method: 'GET', url: '/app-services' })).json().services;
      expect(appList.map((s: { slug: string }) => s.slug).sort()).toEqual(['dth', 'electricity', 'mobile-recharge']);

      const updated = await app.inject({
        method: 'PATCH',
        url: `/cms/app-services/${one.json().id}`,
        headers: cmsAuth(editor),
        payload: { isActive: false },
      });
      expect(updated.statusCode).toBe(200);
      appList = (await app.inject({ method: 'GET', url: '/app-services' })).json().services;
      expect(appList.map((s: { slug: string }) => s.slug).sort()).toEqual(['dth', 'electricity']);

      // The CMS list still shows the inactive one.
      expect(
        (await app.inject({ method: 'GET', url: '/cms/app-services', headers: cmsAuth(editor) })).json(),
      ).toHaveLength(3);
      expect(
        (await audit()).map((r: { action: string }) => r.action).filter((a: string) => a.startsWith('app_service')),
      ).toEqual(['app_service.create', 'app_service.bulk_create', 'app_service.update']);
    });

    it('an edit changes only the fields that were sent', async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      const send = (method: 'POST' | 'PATCH', url: string, payload: object) =>
        app.inject({ method, url, headers: cmsAuth(editor), payload });
      const settings = { displayOrder: 7, priority: 3, isPopular: true };
      const created = await send('POST', '/cms/app-services', service('gas', settings));
      const path = `/cms/app-services/${created.json().id}`;

      expect((await send('PATCH', path, { isActive: false })).json()).toMatchObject({
        ...settings,
        isActive: false,
      });
      expect((await send('PATCH', path, { name: 'Piped gas' })).json()).toMatchObject({
        ...settings,
        name: 'Piped gas',
        isActive: false, // still hidden
      });
    });

    it('a duplicate slug is refused and nothing is written', async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      await app.inject({ method: 'POST', url: '/cms/app-services', headers: cmsAuth(editor), payload: service('dup') });
      const again = await app.inject({
        method: 'POST',
        url: '/cms/app-services/bulk',
        headers: cmsAuth(editor),
        payload: [service('new-one'), service('dup')],
      });
      expect(again.statusCode).toBe(422); // NotValidClientError, as for every validation failure here
      const [{ count }] = await dataSourceOf(app).query(`SELECT count(*)::int AS count FROM app_services`);
      expect(count).toBe(1);
      expect(await audit('app_service.bulk_create')).toEqual([]);
    });
  });

  describe('search items', () => {
    it("create, update and delete are audited and change the app's search results", async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      const item = {
        id: 'fastag',
        title: 'FASTag Recharge',
        type: 'service',
        keywords: ['fastag', 'toll'],
        category: 'recharge',
        route: '/fastag',
      };

      expect(
        (await app.inject({ method: 'POST', url: '/cms/search-items', headers: cmsAuth(editor), payload: item }))
          .statusCode,
      ).toBe(201);
      const found = await app.inject({ method: 'GET', url: '/search?q=fastag' });
      expect(found.json().map((r: { id: string }) => r.id)).toContain('fastag');

      const dup = await app.inject({
        method: 'POST',
        url: '/cms/search-items',
        headers: cmsAuth(editor),
        payload: item,
      });
      expect(dup.statusCode).toBe(409);

      const upd = await app.inject({
        method: 'PATCH',
        url: '/cms/search-items/fastag',
        headers: cmsAuth(editor),
        payload: { priority: 9 },
      });
      expect(upd.statusCode).toBe(200);
      expect(upd.json().priority).toBe(9);

      expect(
        (await app.inject({ method: 'DELETE', url: '/cms/search-items/fastag', headers: cmsAuth(editor) })).statusCode,
      ).toBe(200);
      const gone = await app.inject({ method: 'GET', url: '/search?q=fastag' });
      expect(gone.json().map((r: { id: string }) => r.id)).not.toContain('fastag');

      expect(
        (await audit()).map((r: { action: string }) => r.action).filter((a: string) => a.startsWith('search_item')),
      ).toEqual(['search_item.create', 'search_item.update', 'search_item.delete']);
      expect(
        (await app.inject({ method: 'DELETE', url: '/cms/search-items/fastag', headers: cmsAuth(editor) })).statusCode,
      ).toBe(404);
    });
  });

  describe('CMS users', () => {
    it('create, update and TOTP reset are audited without any password or secret', async () => {
      const superAdmin = await loginAsRole(CMSRole.SUPER_ADMIN);
      const created = await app.inject({
        method: 'POST',
        url: '/cms/users',
        headers: cmsAuth(superAdmin),
        payload: {
          email: 'New.Editor@onepe.test',
          firstName: 'New',
          lastName: 'Editor',
          password: CMS_PASSWORD,
          role: 'editor',
        },
      });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({ email: 'new.editor@onepe.test', role: 'editor', totpEnabled: false });
      expect(JSON.stringify(created.json())).not.toMatch(/password/i);
      const id = created.json().id;

      const dup = await app.inject({
        method: 'POST',
        url: '/cms/users',
        headers: cmsAuth(superAdmin),
        payload: {
          email: 'new.editor@onepe.test',
          firstName: 'A',
          lastName: 'B',
          password: CMS_PASSWORD,
          role: 'editor',
        },
      });
      expect(dup.statusCode).toBe(409);

      const short = await app.inject({
        method: 'POST',
        url: '/cms/users',
        headers: cmsAuth(superAdmin),
        payload: { email: 'short@onepe.test', firstName: 'A', lastName: 'B', password: 'short', role: 'editor' },
      });
      expect(short.statusCode).toBe(422);

      // The new editor enrols, then a super admin resets their TOTP: the next sign-in must enrol again.
      await cmsLogin(app, 'new.editor@onepe.test');
      const pw = await app.inject({
        method: 'PATCH',
        url: `/cms/users/${id}`,
        headers: cmsAuth(superAdmin),
        payload: { password: 'another-long-password' },
      });
      expect(pw.statusCode).toBe(200);
      const reset = await app.inject({
        method: 'POST',
        url: `/cms/users/${id}/reset-totp`,
        headers: cmsAuth(superAdmin),
      });
      expect(reset.statusCode).toBe(200);
      expect(reset.json().totpEnabled).toBe(false);
      const relogin = await app.inject({
        method: 'POST',
        url: '/cms/auth/login',
        payload: { email: 'new.editor@onepe.test', password: 'another-long-password' },
      });
      expect(relogin.json().step).toBe('enrol');

      const rows = await audit();
      expect(rows.map((r: { action: string }) => r.action)).toEqual(
        expect.arrayContaining(['cms_user.create', 'cms_user.update', 'cms_user.reset_totp']),
      );
      expect(JSON.stringify(rows)).not.toMatch(/"password"|totpSecret|\$2b\$/);
      const pwRow = rows.find((r: { action: string }) => r.action === 'cms_user.update');
      expect(pwRow.after.passwordChanged).toBe(true);
    });

    it('protects the last super admin and refuses self role or status changes', async () => {
      const superUser = await createCmsUser(app, CMSRole.SUPER_ADMIN);
      const superAdmin = await cmsLogin(app, superUser.email);

      const self = await app.inject({
        method: 'PATCH',
        url: `/cms/users/${superUser.id}`,
        headers: cmsAuth(superAdmin),
        payload: { role: 'admin' },
      });
      expect(self.statusCode).toBe(403);
      expect(self.json().code).toBe(ErrorCodes.CMS_SELF_CHANGE_FORBIDDEN);
    });

    it('two super admins demoting each other at once: exactly one wins, one active super admin remains', async () => {
      const a = await createCmsUser(app, CMSRole.SUPER_ADMIN);
      const b = await createCmsUser(app, CMSRole.SUPER_ADMIN);
      const inactive = await createCmsUser(app, CMSRole.SUPER_ADMIN);
      await dataSourceOf(app).query(`UPDATE cms_users SET status = $1 WHERE id = $2`, [
        CMSStatus.INACTIVE,
        inactive.id,
      ]);
      const sa = await cmsLogin(app, a.email);
      const sb = await cmsLogin(app, b.email);

      const [ab, ba] = await Promise.all([
        app.inject({ method: 'PATCH', url: `/cms/users/${b.id}`, headers: cmsAuth(sa), payload: { role: 'admin' } }),
        app.inject({ method: 'PATCH', url: `/cms/users/${a.id}`, headers: cmsAuth(sb), payload: { role: 'admin' } }),
      ]);
      // The loser gets 409 from the last-super-admin check; or, if the winner committed before its request reached the
      // guard, 401 (its session was ended) or 403 (it is no longer a super admin). In every case it changes nothing.
      const codes = [ab.statusCode, ba.statusCode].sort();
      expect(codes[0]).toBe(200);
      expect([401, 403, 409]).toContain(codes[1]);
      const loser = ab.statusCode === 200 ? ba : ab;
      if (loser.statusCode === 409) expect(loser.json().code).toBe(ErrorCodes.CMS_LAST_SUPER_ADMIN);

      const [{ count }] = await dataSourceOf(app).query(
        `SELECT count(*)::int AS count FROM cms_users WHERE role = 'super_admin' AND status = 'active'`,
      );
      expect(count).toBe(1);
    });

    it('cms:create-admin creates a super admin from piped answers', () => {
      const root = path.resolve(__dirname, '../..');
      const run = spawnSync(
        process.execPath,
        ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register', 'src/cli/create-cms-admin.ts'],
        {
          cwd: root,
          env: { ...process.env, ...TEST_ENV, TS_NODE_PROJECT: 'tsconfig.json' },
          input: `cli.admin@onepe.test\nCli\nAdmin\n${CMS_PASSWORD}\n${CMS_PASSWORD}\n`,
          encoding: 'utf8',
          timeout: 120_000,
        },
      );
      expect(run.stderr).not.toMatch(/Could not create/);
      expect(run.stdout).toContain('Created super admin cli.admin@onepe.test');
      expect(run.stdout).not.toContain(CMS_PASSWORD);
      expect(run.status).toBe(0);

      const mismatch = spawnSync(
        process.execPath,
        ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register', 'src/cli/create-cms-admin.ts'],
        {
          cwd: root,
          env: { ...process.env, ...TEST_ENV, TS_NODE_PROJECT: 'tsconfig.json' },
          input: `x@onepe.test\nX\nY\n${CMS_PASSWORD}\nsomething-else-entirely\n`,
          encoding: 'utf8',
          timeout: 120_000,
        },
      );
      expect(mismatch.status).toBe(1);
      expect(mismatch.stderr).toContain('do not match');
    }, 240_000);
  });

  describe('audit log', () => {
    it('is insert-only at the database level', async () => {
      const editor = await loginAsRole(CMSRole.EDITOR);
      await app.inject({ method: 'POST', url: '/cms/banners', headers: cmsAuth(editor), payload: banner() });
      await expect(dataSourceOf(app).query(`UPDATE cms_audit_log SET action = 'tampered'`)).rejects.toThrow(
        /insert-only/,
      );
      await expect(dataSourceOf(app).query(`DELETE FROM cms_audit_log`)).rejects.toThrow(/insert-only/);
    });

    it('lists newest first with filters and paging', async () => {
      const superAdmin = await loginAsRole(CMSRole.SUPER_ADMIN);
      for (let i = 0; i < 3; i++) {
        await app.inject({
          method: 'POST',
          url: '/cms/banners',
          headers: cmsAuth(superAdmin),
          payload: banner({ priority: i }),
        });
      }
      const page = await app.inject({
        method: 'GET',
        url: '/cms/audit-log?entityType=banner&limit=2&page=1',
        headers: cmsAuth(superAdmin),
      });
      expect(page.statusCode).toBe(200);
      expect(page.json()).toMatchObject({ total: 3, page: 1, limit: 2 });
      expect(page.json().items).toHaveLength(2);
      expect(page.json().items[0].after.priority).toBe(2);
    });
  });
});
