import { Transaction } from '@modules/database/entities/transaction.entity';
import { User } from '@modules/database/entities/user.entity';
import { WalletLedger } from '@modules/database/entities/wallet-ledger.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { PaymentGatewaySettingsService } from '@modules/payments/payment-gateway-settings.service';
import { RechargeProviderSettingsService } from '@modules/provider/recharge-provider-settings.service';
import { UsersService } from '@modules/users/users.service';
import { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { TEST_ENV } from '../setup/test-env';

export const dataSourceOf = (app: INestApplication): DataSource => app.get(DataSource);

/**
 * Reference data seeded by migrations (SeedOperatorCircle, SeedDummyJioPlans). Truncating it would leave
 * later tests with no plans, and nothing re-seeds it within a run. Tests must not modify these tables.
 */
export const REFERENCE_TABLES: readonly string[] = ['typeorm_migrations', 'operator_circles', 'mobile_plans'];

/**
 * Empties every table except the migrations ledger and REFERENCE_TABLES. Real commits, not a rolled-back transaction,
 * so money and concurrency tests can exercise actual row locks.
 */
export async function truncateAllTables(app: INestApplication): Promise<void> {
  const ds = dataSourceOf(app);
  const rows: { tablename: string }[] = await ds.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT (tablename = ANY($1))`,
    [REFERENCE_TABLES],
  );
  if (rows.length === 0) return;
  const sql = `TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`;
  // The notification worker can still be inserting rows from the previous test's queued jobs; Postgres then picks the
  // TRUNCATE as the deadlock victim (40P01). Retrying is safe: TRUNCATE is all-or-nothing.
  for (let attempt = 1; ; attempt++) {
    try {
      await ds.query(sql);
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== '40P01' || attempt === 3) throw error;
    }
  }
  await ds.query(`INSERT INTO reward_account DEFAULT VALUES`); // its one row, as the migration makes it
  // Phase C settings live in memory and are re-seeded from env/adapters when their table is empty, as on first boot.
  await app.get(PaymentGatewaySettingsService).refresh();
  await app.get(RechargeProviderSettingsService).refresh();
}

/**
 * Deletes rate-limit counters, OTP throttles and sessions from the Redis test DB. BullMQ keys are left
 * alone, because flushing them under a running worker breaks it. Uses a raw client: the app's client
 * adds `keyPrefix` to DEL arguments but not to SCAN results.
 */
export async function clearRedisState(): Promise<void> {
  const prefix = TEST_ENV.REDIS_KEY_PREFIX;
  const redis = testRedis();
  try {
    // plans:* is the read-through plan cache (PlansService); left alone it would hide DB changes between tests.
    for (const pattern of [`${prefix}rate_limit:*`, `${prefix}otp_rate:*`, `${prefix}session:*`, `${prefix}plans:*`]) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
        cursor = next;
        if (keys.length) await redis.del(...keys);
      } while (cursor !== '0');
    }
  } finally {
    redis.disconnect();
  }
}

/** A raw client (no keyPrefix) on the given logical DB; defaults to the test DB. The caller disconnects it. */
export function testRedis(db: number = Number(TEST_ENV.REDIS_DB)): Redis {
  return new Redis({
    host: TEST_ENV.REDIS_HOST,
    port: Number(TEST_ENV.REDIS_PORT),
    password: TEST_ENV.REDIS_PASSWORD || undefined,
    db,
  });
}

/** Unique, valid Indian E.164 number per call, so tests never share rate-limit or OTP state. */
let phoneCounter = 0;
export function uniquePhone(): string {
  phoneCounter += 1;
  const suffix = String((Date.now() % 1_000_000) * 100 + (phoneCounter % 100))
    .padStart(8, '0')
    .slice(-8);
  return `+9198${suffix}`;
}

/**
 * Creates a user + wallet through the real UsersService, optionally seeding a balance.
 * The seed writes the balance column directly, with no ledger entry. Use it only to set up
 * preconditions; behaviour under test must go through the real services and endpoints.
 */
export async function createUserWithWallet(
  app: INestApplication,
  options: { phone?: string; balancePaise?: number } = {},
): Promise<{ user: User; wallet: Wallet }> {
  const user = await app.get(UsersService).createWithPhone(options.phone ?? uniquePhone());
  if (options.balancePaise) {
    await dataSourceOf(app).getRepository(Wallet).update({ userId: user.id }, { balance: options.balancePaise });
  }
  return { user, wallet: await readWallet(app, user.id) };
}

export function readWallet(app: INestApplication, userId: string): Promise<Wallet> {
  return dataSourceOf(app).getRepository(Wallet).findOneOrFail({ where: { userId } });
}

export function readUser(app: INestApplication, phone: string): Promise<User | null> {
  return dataSourceOf(app).getRepository(User).findOne({ where: { phone } });
}

export function ledgerFor(app: INestApplication, walletId: string): Promise<WalletLedger[]> {
  return dataSourceOf(app)
    .getRepository(WalletLedger)
    .find({ where: { walletId }, order: { createdAt: 'ASC' } });
}

export function transactionsFor(app: INestApplication, userId: string): Promise<Transaction[]> {
  return dataSourceOf(app)
    .getRepository(Transaction)
    .find({ where: { userId }, order: { createdAt: 'ASC' } });
}

export function topupsFor(app: INestApplication, userId: string): Promise<WalletTopups[]> {
  return dataSourceOf(app)
    .getRepository(WalletTopups)
    .find({ where: { userId }, order: { createdAt: 'ASC' } });
}
