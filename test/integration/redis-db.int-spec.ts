import { CacheService } from '@modules/cache/cache.service';
import { ProviderStatsService } from '@modules/provider/provider-stats.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { TEST_ENV } from './setup/test-env';
import { createTestApp } from './support/app';
import { clearRedisState, testRedis, truncateAllTables, uniquePhone } from './support/db';

/**
 * M12.16: the app's Redis clients must use the logical DB from REDIS_DB. They used to be forced to DB 0,
 * so wiping REDIS_DB left sessions, rate limits and the plan cache behind, and tests polluted dev's DB 0.
 */
describe('Redis logical database (REDIS_DB)', () => {
  let app: NestFastifyApplication;
  const testDb = Number(TEST_ENV.REDIS_DB);
  const prefix = TEST_ENV.REDIS_KEY_PREFIX;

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

  it('runs the test suite on a non-zero REDIS_DB, so the checks below can tell DBs apart', () => {
    expect(testDb).toBeGreaterThan(0);
  });

  it('connects every injected app client to REDIS_DB', () => {
    expect(app.get(CacheService).redis.options.db).toBe(testDb);
    expect(app.get(ProviderStatsService).redis.options.db).toBe(testDb);
  });

  it('writes keys from a real request into REDIS_DB and none into DB 0', async () => {
    const phone = uniquePhone();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/request-otp',
      payload: { phone, type: 'phone_verification' },
    });
    expect(res.statusCode).toBe(200);

    const key = `${prefix}rate_limit:/auth/request-otp:phone:${phone}`;
    const inTestDb = testRedis();
    const inDb0 = testRedis(0);
    try {
      expect(await inTestDb.exists(key)).toBe(1);
      expect(await inDb0.exists(key)).toBe(0);
    } finally {
      inTestDb.disconnect();
      inDb0.disconnect();
    }
  });
});
