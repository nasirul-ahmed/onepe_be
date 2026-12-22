import * as fs from 'fs';
import * as path from 'path';

export const MIGRATIONS_DIR = path.resolve(__dirname, '../../../src/modules/database/migrations');

type MigrationClass = new () => unknown;

/** Every migration class in the source tree, in file order. Requires `.ts` loading (ts-node or Jest). */
export function loadAllMigrationClasses(): MigrationClass[] {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => /\.(ts|js)$/.test(file) && !file.endsWith('.d.ts'))
    .sort();

  // File names are only known at runtime, so a static import is not possible.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loadExports = (file: string): unknown[] => Object.values(require(path.join(MIGRATIONS_DIR, file)));

  return files.flatMap(loadExports).filter((value): value is MigrationClass => typeof value === 'function');
}

export function migrationName(migration: MigrationClass): string {
  const instance = new migration() as { name?: string };
  return instance.name ?? migration.name;
}
