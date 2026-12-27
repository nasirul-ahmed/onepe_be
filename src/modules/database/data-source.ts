import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { DATABASE_ENTITIES } from './database-entities';

dotenv.config();

const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST || 'localhost',
  port: parseInt(process.env.POSTGRES_PORT) || 5432,
  username: process.env.POSTGRES_USER || 'postgres',
  password: process.env.POSTGRES_PASSWORD || 'root',
  database: process.env.POSTGRES_DB || 'onepe_dev',
  ssl: process.env.POSTGRES_SSL === 'true',
  synchronize: false, // Always false for production
  logging: process.env.NODE_ENV === 'development' ? ['query', 'error'] : ['error'],
  // Same list as the app; a glob here picked up unregistered entities and missed entities/app-service.ts.
  entities: DATABASE_ENTITIES,
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  migrationsTableName: 'typeorm_migrations',
  migrationsRun: false, // Run manually for production safety

  // Production optimizations
  extra: {
    options: '-c timezone=UTC', // like the app's own connection
    max: 20, // Maximum number of connections in the pool
    min: 5, // Minimum number of connections in the pool
    acquireTimeoutMillis: 60000, // Connection acquire timeout
    idleTimeoutMillis: 30000, // Connection idle timeout
  },
});

export default AppDataSource;
