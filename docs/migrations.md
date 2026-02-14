# 📦 Database Migrations Guide  
(TypeORM + NestJS)

---

## 1️⃣ Overview

We use **TypeORM migrations** to manage database schema changes in a version-controlled and production-safe way.

⚠️ We DO NOT use `synchronize: true` in production.

All schema changes must go through migrations.

---

## 2️⃣ Why We Use Migrations

Migrations allow us to:

- Version-control database schema
- Track schema history
- Safely deploy changes to production
- Avoid accidental data loss
- Collaborate safely in a team

---

## 3️⃣ Project Structure

```
libs/modules/database/
  ├── data-source.ts
  ├── entities/
  └── migrations/
```

- `data-source.ts` → TypeORM configuration
- `entities/` → Entity definitions
- `migrations/` → Generated migration files

---

## 4️⃣ Migration Workflow (Development)

Whenever you modify an entity:

### Step 1 — Generate Migration

```bash
yarn migration:generate
```

This compares:

```
Entities vs Current Database
```

And generates a migration file inside:

```
libs/modules/database/migrations/
```

---

### Step 2 — Review Generated Migration

Before running:

- Verify table names
- Verify column types
- Verify indexes
- Verify constraints
- Ensure nothing unintended is dropped

⚠️ Never blindly run migrations.

---

### Step 3 — Run Migration

```bash
yarn migration:run
```

This:

- Executes pending migrations
- Records execution in `typeorm_migrations` table

---

## 5️⃣ Reverting a Migration

To revert the last migration:

```bash
yarn migration:revert
```

This executes the `down()` method of the latest migration.

⚠️ Only reverts the most recent migration.

---

## 6️⃣ Production Deployment Strategy

In production:

1. Build project
2. Run migrations
3. Start application

Example:

```bash
yarn build
yarn migration:run:prod
node dist/main.js
```

⚠️ Never run migrations automatically in multiple replicas.

Migrations must be executed **once per deployment**.

---

## 7️⃣ Important Rules

### ✅ Always:

- Commit migration files to git
- Review migration SQL before running
- Generate migration after entity changes
- Use explicit migration commands

### ❌ Never:

- Use `synchronize: true` in production
- Edit migration file after it has run in production
- Delete executed migration files
- Run migrations from multiple app instances
- Push entity changes without migration

---

## 8️⃣ Enum Handling (PostgreSQL)

Postgres enums are database-level types.

If you drop a table, enum types remain.

To manually remove enum (development only):

```sql
DROP TYPE IF EXISTS enum_name CASCADE;
```

⚠️ Be cautious when modifying enums in production.

---

## 9️⃣ Common Errors & Fixes

### ❌ Database does not exist

Create database manually:

```sql
CREATE DATABASE onepe_dev;
```

---

### ❌ Enum already exists

Drop enum manually (development only):

```sql
DROP TYPE IF EXISTS enum_name CASCADE;
```

---

### ❌ No migrations pending

Possible reasons:

- No migration files exist
- Migration already executed
- Wrong data-source path used

---

## 🔟 Best Practices

- Keep production DB access restricted
- Use meaningful migration names
- Prefer adding new columns over modifying existing ones
- Avoid dropping columns in production without backup
- Avoid enums if frequent changes are expected

---

## 1️⃣1️⃣ Migration Naming Convention

Use meaningful names:

```
AddWalletTable
AddUserReferralStats
UpdateTransactionStatusEnum
```

Avoid generic names like:

```
Init
Test
Migration1
```

---

## 1️⃣2️⃣ Deployment Safety Checklist

Before running migrations in production:

- Backup database
- Verify migration SQL
- Test migration in staging
- Ensure single execution instance
- Monitor logs

---

## 🚀 Summary

Schema change workflow:

```
Change Entity
   ↓
Generate Migration
   ↓
Review Migration
   ↓
Run Migration
   ↓
Commit Migration File
```

Migrations are mandatory for all schema updates.

No shortcuts.  
No `synchronize` in production.
