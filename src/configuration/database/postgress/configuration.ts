import { registerAs } from '@nestjs/config';
import { IPostgresConnectionOptions } from '@shared/interfaces/IPostgesConnectionOptions';
import * as env from 'env-var';

export default registerAs('database.postgres', (): IPostgresConnectionOptions => {
  const isProd = env.get('NODE_ENV').default('development').asString() === 'production';

  return {
    synchronize: !isProd, // Only sync in development, never in production
    host: env.get('POSTGRES_HOST').required(true).asString(),
    port: env.get('POSTGRES_PORT').default(5432).asPortNumber(),
    username: env.get('POSTGRES_USER').required(true).asString(),
    password: env.get('POSTGRES_PASSWORD').required(true).asString(),
    database: env.get('POSTGRES_DB').required(true).asString(),
    ssl: env.get('POSTGRES_SSL').default('false').asBoolStrict(),
  };
});
