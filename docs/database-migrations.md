# Database Migration System

## Overview

This document explains the database migration system setup for the OneP backend, including the purpose and usage of the `data-source.ts` file.

## Why We Need `data-source.ts`

### 1. **Separation of Concerns**

Our application has two different database configuration needs:

- **Runtime Configuration** (`src/configuration/database/`): Used by the NestJS application during runtime
- **CLI Configuration** (`src/data-source.ts`): Used by TypeORM CLI for migrations, schema generation, and other development tasks

### 2. **Migration Management**

The `data-source.ts` file enables proper database schema evolution:

- **Version Control**: Each migration has a timestamp, ensuring ordered execution
- **Production Safety**: Replaces dangerous `synchronize: true` with controlled migrations
- **Rollback Capability**: Allows reverting schema changes if needed
- **Team Collaboration**: Ensures all developers have identical database schemas

### 3. **Production Deployment**

Enables safe production deployments:

- **Pre-deployment Migrations**: Update schema before deploying new code
- **Zero-downtime Deployments**: Apply schema changes without application restarts
- **CI/CD Integration**: Automated database updates in deployment pipelines

## File Structure

```
src/
├── data-source.ts              # TypeORM CLI configuration
├── configuration/
│   └── database/
│       ├── configuration.module.ts  # NestJS runtime configuration
│       └── postgress/
│           └── configuration.ts     # PostgreSQL settings
└── migrations/                 # Generated migration files
    └── 1757103075249-InitialMigration.ts
```

## Data Source Configuration

### Environment Variables

The `data-source.ts` file uses these environment variables:

```env
# PostgreSQL Configuration
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your_password
POSTGRES_DB=onepe_be
POSTGRES_SSL=false
NODE_ENV=development
```

### Key Features

```typescript
// src/data-source.ts
const AppDataSource = new DataSource({
  type: 'postgres',
  
  // Environment-based configuration
  host: process.env.POSTGRES_HOST || 'localhost',
  username: process.env.POSTGRES_USER || 'postgres',
  
  // Production safety
  synchronize: false, // Never auto-sync in production
  migrationsRun: false, // Manual migration control
  
  // All entity files
  entities: [User, Wallet, Transaction, /* ... */],
  
  // Migration settings
  migrations: ['dist/migrations/*.js'],
  migrationsTableName: 'typeorm_migrations',
  
  // Production optimizations
  extra: {
    max: 20, // Connection pool size
    min: 5,
    acquireTimeoutMillis: 60000,
    idleTimeoutMillis: 30000,
  },
});
```

## Migration Commands

### Available Scripts

```json
{
  "migration:generate": "typeorm migration:generate -d dist/data-source.js",
  "migration:run": "typeorm migration:run -d dist/data-source.js",
  "migration:revert": "typeorm migration:revert -d dist/data-source.js",
  "migration:show": "typeorm migration:show -d dist/data-source.js"
}
```

### Usage Examples

#### 1. Generate a New Migration

```bash
# Build the project first
yarn build

# Generate migration for schema changes
yarn migration:generate src/migrations/AddUserPhoneColumn
```

#### 2. Run Migrations

```bash
# Apply pending migrations
yarn migration:run
```

#### 3. Check Migration Status

```bash
# Show migration history
yarn migration:show
```

#### 4. Rollback Last Migration

```bash
# Revert the last applied migration
yarn migration:revert
```

## Development Workflow

### 1. **Making Entity Changes**

```typescript
// Example: Adding a new column to User entity
@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  email: string;

  // New column
  @Column({ nullable: true })
  phoneNumber?: string;
}
```

### 2. **Generate Migration**

```bash
yarn build
yarn migration:generate src/migrations/AddUserPhoneColumn
```

### 3. **Review Generated Migration**

```typescript
// src/migrations/TIMESTAMP-AddUserPhoneColumn.ts
export class AddUserPhoneColumn implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "phoneNumber" character varying`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "phoneNumber"`);
  }
}
```

### 4. **Apply Migration**

```bash
yarn migration:run
```

## Production Deployment

### 1. **Pre-deployment**

```bash
# Build the application
yarn build

# Run migrations
yarn migration:run
```

### 2. **Deployment Process**

```bash
# 1. Deploy new code
# 2. Restart application
# 3. Verify functionality
```

### 3. **Rollback (if needed)**

```bash
# Revert database changes
yarn migration:revert

# Rollback application deployment
```

## Entity Organization

Our entities are organized by modules:

```
src/modules/
├── auth/entities/
│   └── otp.entity.ts
├── banners/entities/
│   └── banner.entity.ts
├── notifications/entities/
│   ├── notification.entity.ts
│   └── notification-preference.entity.ts
├── plans/entities/
│   ├── plan.entity.ts
│   ├── operator.entity.ts
│   └── circle.entity.ts
├── transactions/entities/
│   └── transaction.entity.ts
├── users/entities/
│   └── user.entity.ts
└── wallet/entities/
    └── wallet.entity.ts
```

All entities are imported in `data-source.ts` to ensure migrations capture all schema changes.

## Best Practices

### 1. **Always Build First**

```bash
# Required before generating migrations
yarn build
```

### 2. **Review Migrations**

- Always review generated migration files
- Ensure `up` and `down` methods are correct
- Test migrations on development database first

### 3. **Backup Before Production**

```bash
# Create database backup before running migrations
pg_dump onepe_production > backup_$(date +%Y%m%d_%H%M%S).sql
```

### 4. **Environment-Specific Settings**

```typescript
// Production settings
const isProduction = process.env.NODE_ENV === 'production';

const AppDataSource = new DataSource({
  // ...other config
  logging: isProduction ? ['error'] : ['query', 'error'],
  ssl: isProduction ? { rejectUnauthorized: false } : false,
  extra: {
    max: isProduction ? 20 : 5,
    // ...
  },
});
```

### 5. **Migration Naming**

Use descriptive names for migrations:

```bash
# Good
yarn migration:generate src/migrations/AddUserEmailVerification
yarn migration:generate src/migrations/CreateNotificationPreferencesTable

# Avoid
yarn migration:generate src/migrations/Migration1
yarn migration:generate src/migrations/Update
```

## Troubleshooting

### Common Issues

#### 1. **"Cannot find module" Error**

```bash
# Solution: Build the project first
yarn build
```

#### 2. **"Password authentication failed"**

```bash
# Check environment variables
cat .env | grep POSTGRES
```

#### 3. **"Multiple exports" Error**

Ensure `data-source.ts` has only one default export:

```typescript
// ✅ Correct
export default AppDataSource;

// ❌ Incorrect
export const AppDataSource = new DataSource({...});
export default AppDataSource;
```

#### 4. **Migration Path Issues**

Ensure migration paths match:

```typescript
// In data-source.ts
migrations: ['dist/migrations/*.js'], // Use compiled JS files

// Not
migrations: ['src/migrations/*.ts'], // Don't use TS files
```

## Security Considerations

### 1. **Environment Variables**

```env
# Production
POSTGRES_HOST=production-db-host
POSTGRES_SSL=true

# Development
POSTGRES_HOST=localhost
POSTGRES_SSL=false
```

### 2. **Connection Pooling**

```typescript
extra: {
  max: 20, // Prevent connection exhaustion
  min: 5,
  acquireTimeoutMillis: 60000,
  idleTimeoutMillis: 30000,
},
```

### 3. **Migration Safety**

- Never use `synchronize: true` in production
- Always review migrations before applying
- Test migrations on staging environment
- Keep database backups

This migration system ensures safe, controlled database evolution throughout the application lifecycle.
