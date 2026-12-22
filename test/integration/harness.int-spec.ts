import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadAllMigrationClasses, migrationName } from './setup/migrations';
import { createTestApp } from './support/app';
import { createUserWithWallet, dataSourceOf, ledgerFor, readWallet, truncateAllTables } from './support/db';

/**
 * Proves the harness itself: real Postgres schema from migrations, the full app boots, and the
 * seeding helpers work. If this file fails, no other integration result can be trusted.
 */
describe('Integration harness', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
  });

  it('connects to the dedicated test database', async () => {
    const [{ db }] = await dataSourceOf(app).query('SELECT current_database() AS db');
    expect(db).toMatch(/_test$/);
  });

  it('builds the wallet and payment tables from the real migrations', async () => {
    const rows: { table_name: string }[] = await dataSourceOf(app).query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const tables = rows.map((r) => r.table_name);

    expect(tables).toEqual(
      expect.arrayContaining([
        'users',
        'otps',
        'wallets',
        'wallet_ledger',
        'wallet_topups',
        'transactions',
        'payment_webhook_events',
        'search_items',
        'mobile_plans',
        'operator_circles',
        'service_orders',
        'user_preferences',
        'app_services',
      ]),
    );
  });

  it('applies every migration in the source tree to an empty schema', async () => {
    const applied: { name: string }[] = await dataSourceOf(app).query('SELECT name FROM typeorm_migrations');
    expect(applied.map((m) => m.name).sort()).toEqual(loadAllMigrationClasses().map(migrationName).sort());
  });

  it('migrations produce exactly the schema the entities describe (no pending migration)', async () => {
    // Same check as `migration:generate` finding nothing to do. If this fails, an entity changed without
    // a migration (or vice versa): the listed SQL is what the missing migration must contain.
    const pending = await dataSourceOf(app).driver.createSchemaBuilder().log();
    expect(pending.upQueries.map((q) => q.query)).toEqual([]);
  });

  it('seeds the demo reference data: operator circles and plans', async () => {
    const ds = dataSourceOf(app);
    const [{ circles }] = await ds.query('SELECT count(*)::int AS circles FROM operator_circles');
    const [{ plans }] = await ds.query(
      `SELECT count(*)::int AS plans FROM mobile_plans WHERE "operatorId" = 'JIO' AND "circleId" = 'MADHYA_PRADESH'`,
    );
    expect(circles).toBe(88); // 22 circles x JIO, AIRTEL, VI, BSNL
    expect(plans).toBe(7);
  });

  it('serves HTTP through the real Fastify pipeline', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });

  it('seeds a user with a wallet balance in paise, with no ledger entries', async () => {
    const { user, wallet } = await createUserWithWallet(app, { balancePaise: 50_000 });

    expect(wallet.userId).toBe(user.id);
    expect(wallet.balance).toBe(50_000);
    expect(wallet.heldBalance).toBe(0);
    expect(await ledgerFor(app, wallet.id)).toHaveLength(0);
    expect((await readWallet(app, user.id)).balance).toBe(50_000);
  });

  it('starts every test from empty tables, keeping migration-seeded reference data', async () => {
    const ds = dataSourceOf(app);
    const [{ users }] = await ds.query('SELECT count(*)::int AS users FROM users');
    const [{ plans }] = await ds.query('SELECT count(*)::int AS plans FROM mobile_plans');
    expect(users).toBe(0);
    expect(plans).toBeGreaterThan(0);
  });
});
