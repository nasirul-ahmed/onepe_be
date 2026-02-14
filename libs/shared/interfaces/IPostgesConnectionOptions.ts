export interface IPostgresConnectionOptions {
  type: string;
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  ssl: boolean;
  synchronize?: boolean;
  migrationsRun?: boolean;
  migrationsTableName?: string;
  logging?: boolean | 'all' | ('query' | 'schema' | 'error' | 'warn' | 'info' | 'log' | 'migration')[];
  extra?: {
    max?: number;
    min?: number;
    acquireTimeoutMillis?: number;
    idleTimeoutMillis?: number;
  };
}
