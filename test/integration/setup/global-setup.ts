/* eslint-disable @typescript-eslint/no-var-requires */
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { applyTestEnv, assertSafeTestTarget, TEST_ENV } from './test-env';

/**
 * Runs once per `yarn test:integration`, before any test file:
 *   1. creates the test database if it is missing
 *   2. drops and recreates the `public` schema, so every run starts from empty
 *   3. builds the schema with every real migration, from an empty schema
 *   4. flushes the dedicated Redis test DB (sessions, rate limits, queues from earlier runs)
 *
 * No `synchronize`: the schema under test is exactly what the migrations produce.
 */
export default async function globalSetup(): Promise<void> {
  applyTestEnv();
  assertSafeTestTarget();

  // Global setup runs outside the Jest runtime, so TypeScript and the path aliases (@shared/…) need ts-node and
  // tsconfig-paths. They must be registered before the data source is required; a static import would run first.
  /* eslint-disable @typescript-eslint/no-require-imports */
  require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'commonjs' } });
  require('tsconfig-paths/register');
  // The same DataSource `yarn migration:run` uses (entities + migrations glob). It reads POSTGRES_* from
  // process.env, which applyTestEnv() has already pointed at the test database. Using it here means the test
  // proves the exact command a developer runs. Entity metadata matters: the seed migrations insert by table name.
  const cliDataSource: DataSource = require('../../../src/modules/database/data-source').default;
  /* eslint-enable @typescript-eslint/no-require-imports */

  const connection = {
    type: 'postgres' as const,
    host: TEST_ENV.POSTGRES_HOST,
    port: Number(TEST_ENV.POSTGRES_PORT),
    username: TEST_ENV.POSTGRES_USER,
    password: TEST_ENV.POSTGRES_PASSWORD,
  };

  await ensureDatabaseExists(connection, TEST_ENV.POSTGRES_DB);

  if (cliDataSource.options.database !== TEST_ENV.POSTGRES_DB) {
    throw new Error(`Refusing to migrate: CLI data source points at "${cliDataSource.options.database}"`);
  }
  const dataSource = cliDataSource.setOptions({ logging: ['error'] });

  await dataSource.initialize();
  try {
    await dataSource.query('DROP SCHEMA IF EXISTS public CASCADE');
    await dataSource.query('CREATE SCHEMA public');
    // Nothing is created by hand: an empty schema plus the real migrations must yield the full schema.
    // (TypeORM may add uuid-ossp on connect, but the DROP SCHEMA above removes it again, so the
    // migrations must create it themselves.)
    await dataSource.runMigrations({ transaction: 'all' });
  } finally {
    await dataSource.destroy();
  }

  const redis = new Redis({
    host: TEST_ENV.REDIS_HOST,
    port: Number(TEST_ENV.REDIS_PORT),
    password: TEST_ENV.REDIS_PASSWORD || undefined,
    db: Number(TEST_ENV.REDIS_DB),
  });
  try {
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

async function ensureDatabaseExists(
  connection: { type: 'postgres'; host: string; port: number; username: string; password: string },
  database: string,
): Promise<void> {
  const admin = new DataSource({ ...connection, database: 'postgres' });
  await admin.initialize();
  try {
    const rows = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (rows.length === 0) {
      await admin.query(`CREATE DATABASE "${database}"`);
    }
  } finally {
    await admin.destroy();
  }
}
