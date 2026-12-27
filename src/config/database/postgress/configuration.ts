import { registerAs } from '@nestjs/config';
import { IPostgresConnectionOptions } from '@shared/interfaces/IPostgesConnectionOptions';
import * as env from 'env-var';

export default registerAs('database.postgres', (): IPostgresConnectionOptions => {
  const isProd = env.get('NODE_ENV').default('development').asString() === 'production';

  return {
    type: 'postgres',
    // Never use synchronize in production - always use migrations
    synchronize: false,

    // Migration settings
    migrationsRun: isProd, // Auto-run migrations in production
    migrationsTableName: 'typeorm_migrations',

    // Connection settings
    host: env.get('POSTGRES_HOST').required(true).asString(),
    port: env.get('POSTGRES_PORT').default(5432).asPortNumber(),
    username: env.get('POSTGRES_USER').required(true).asString(),
    password: env.get('POSTGRES_PASSWORD').required(true).asString(),
    database: env.get('POSTGRES_DB').required(true).asString(),
    ssl: env.get('POSTGRES_SSL').default('false').asBoolStrict(),

    // Logging
    logging: isProd
      ? ['error']
      : [
          // 'query',
          'error',
        ],

    // Connection pool settings for production
    extra: {
      // Sessions run on UTC whatever the database server is set to: `now()` fills columns that carry no time zone.
      options: '-c timezone=UTC',
      max: env.get('POSTGRES_POOL_MAX').default(20).asIntPositive(),
      min: env.get('POSTGRES_POOL_MIN').default(5).asIntPositive(),
      acquireTimeoutMillis: env.get('POSTGRES_ACQUIRE_TIMEOUT').default(60000).asIntPositive(),
      idleTimeoutMillis: env.get('POSTGRES_IDLE_TIMEOUT').default(600000).asIntPositive(),
    },
  };
});
