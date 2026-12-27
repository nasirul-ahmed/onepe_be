// pm2 cluster mode: N copies of the same app share PORT from .env (Node cluster round-robin).
//
// Postgres connection budget: every instance opens its own TypeORM pool of POSTGRES_POOL_MAX (default 20).
//   instances × POSTGRES_POOL_MAX + migrations/admin/monitoring  <  max_connections − superuser_reserved_connections
//   Local (2026-12-17): max_connections 100, reserved 3 → 4 × 20 = 80 leaves 17 spare. Check every environment
//   (`SHOW max_connections;`) before raising instances, or lower POSTGRES_POOL_MAX.
//
// Safe with several instances today: each runs a BullMQ worker on be_notification_queue (jobs are claimed
// once), service-order events are handled in the process that emits them. @nestjs/schedule crons ARE enabled
// (since M3, 2026-12-23) and every instance runs every cron: the service-order crons serialise per order with a
// Redis lock (lock:order:<id>), the top-up check settles on a locked row, and the daily plan sync is claimed once a day in
// Redis. See .claude/rules/redis-queues-workers.md before adding a cron.
//
// NODE_ENV is deliberately not set here: it comes from .env. Forcing 'development' turned on TypeORM
// synchronize (Known issue #5) and non-secure cookies in every instance.
const env = require('dotenv').config({ path: '.env' });

module.exports = {
  apps: [
    {
      name: 'onepe-be',
      script: 'dist/main.js',
      exec_mode: 'cluster',
      instances: 4,
      // enableShutdownHooks() closes the HTTP server, DB pool and BullMQ worker; give it time before SIGKILL
      // (pm2's default is 1.6 s).
      kill_timeout: 10000,
      // The app sets UTC itself (src/bootstrap/require-utc.ts); this covers anything that runs before it.
      env: { ...env.parsed, TZ: 'UTC' },
    },
  ],
};
