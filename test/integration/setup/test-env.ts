/**
 * The complete environment for integration tests.
 *
 * Every variable the app reads is set here explicitly, so nothing leaks in from a developer's `.env`.
 * @nestjs/config and dotenv never override a variable that is already present in `process.env`,
 * including an empty string. Connection targets can be overridden with TEST_* variables, for CI.
 */
export const TEST_DB_NAME = process.env.TEST_POSTGRES_DB ?? 'onepe_test';
export const TEST_REDIS_DB = process.env.TEST_REDIS_DB ?? '15';

export const TEST_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '3999', // the app is never bound to a port in tests; requests go through Fastify inject
  FE_BASE_URL: 'http://localhost:3001',
  CORS_ORIGINS: 'https://admin.onepe.test',

  POSTGRES_HOST: process.env.TEST_POSTGRES_HOST ?? 'localhost',
  POSTGRES_PORT: process.env.TEST_POSTGRES_PORT ?? '5432',
  POSTGRES_USER: process.env.TEST_POSTGRES_USER ?? 'postgres',
  POSTGRES_PASSWORD: process.env.TEST_POSTGRES_PASSWORD ?? 'root',
  POSTGRES_DB: TEST_DB_NAME,
  POSTGRES_SSL: 'false',
  POSTGRES_POOL_MAX: '10',
  POSTGRES_POOL_MIN: '1',
  POSTGRES_ACQUIRE_TIMEOUT: '10000',
  POSTGRES_IDLE_TIMEOUT: '10000',

  REDIS_HOST: process.env.TEST_REDIS_HOST ?? 'localhost',
  REDIS_PORT: process.env.TEST_REDIS_PORT ?? '6379',
  REDIS_USERNAME: '',
  REDIS_PASSWORD: process.env.TEST_REDIS_PASSWORD ?? '',
  REDIS_DB: TEST_REDIS_DB, // a separate logical DB: flushing it never touches dev data in DB 0
  REDIS_KEY_PREFIX: 'onepe_test:',
  REDIS_NAME_MASTER: '',

  JWT_SECRET: 'integration-test-jwt-secret',
  JWT_REFRESH_SECRET: 'integration-test-refresh-secret',
  JWT_VALIDITY: '15m',
  JWT_REFRESH_VALIDITY: '7d',
  DISABLE_DUPLICATE_JWT_CHECK: 'false', // env-var's asBool() rejects an empty string
  COOKIE_DOMAIN: '',

  // Phase B CMS. Distinct from JWT_SECRET (the app refuses to boot otherwise); the TOTP key is 32 bytes, base64.
  CMS_JWT_SECRET: 'integration-test-cms-jwt-secret-0123456789',
  CMS_TOTP_KEY: Buffer.alloc(32, 7).toString('base64'),
  CMS_ACCESS_VALIDITY: '15m',
  CMS_TOTP_ISSUER: 'OnePe Admin (test)',

  LOG_LEVEL_APP: 'error',
  LOG_APP_MAX_DEPTH: '10',

  // Tests must never reach a real payment provider.
  // Razorpay stays unconfigured: its SDK client is built lazily (M5), so empty keys no longer abort boot.
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
  RAZORPAY_WEBHOOK_SECRET: '',
  // Cashfree is enabled with dummy credentials and is the default gateway, so the top-up route runs the real
  // adapter. Tests stub only the SDK's HTTP call (PGCreateOrder) and sign webhooks with this secret.
  CASHFREE_ENV: 'SANDBOX',
  CASHFREE_APP_ID: 'cf_test_integration_dummy',
  CASHFREE_SECRET_KEY: 'cf_integration_dummy_secret',
  CASHFREE_WEBHOOK_SECRET: '',
  CASHFREE_BASE_URL: '',
  // M5. The demo gateway is loaded (NODE_ENV=test is not production); demo-payments.int-spec.ts switches the
  // default gateway to demo for its own app instance.
  PAYMENTS_DEFAULT_GATEWAY: 'cashfree',
  PAYMENTS_DEMO_ENABLED: 'true',
  DEMO_WEBHOOK_SECRET: 'integration-demo-webhook-secret',

  // M7: the fixed dev OTP 123456 is stored only with this flag (allowed in development/test only).
  OTP_DEV_BYPASS: 'true',

  DEMO_SUCCESS_RATE: '100',
  PLANS_API_URL: '',
  PLANS_API_KEY: '',
  MNP_LOOKUP_API_URL: '',
  MNP_LOOKUP_API_KEY: '',

  // Tests must never send a real SMS.
  SMS_DAILY_LIMIT: '2000',
  TWILIO_ACCOUNT_SID: '',
  TWILIO_AUTH_TOKEN: '',
  TWILIO_FROM: '',
  TWILIO_MESSAGING_SERVICE_SID: '',

  FIREBASE_ENABLED: 'false',
  FIREBASE_SERVICE_ACCOUNT: '',
};

export function applyTestEnv(): void {
  Object.assign(process.env, TEST_ENV);
}

/**
 * The harness drops the whole `public` schema and flushes a Redis DB. Refuse to run unless both
 * targets are unmistakably test-only.
 */
export function assertSafeTestTarget(): void {
  const db = process.env.POSTGRES_DB ?? '';
  const redisDb = process.env.REDIS_DB ?? '';

  if (!db.endsWith('_test')) {
    throw new Error(`Refusing to run integration tests: POSTGRES_DB "${db}" does not end with "_test".`);
  }
  if (redisDb === '' || redisDb === '0') {
    throw new Error(`Refusing to run integration tests: REDIS_DB must be a dedicated non-zero DB (got "${redisDb}").`);
  }
}
