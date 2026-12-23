/**
 * Boots the real AppModule once in its own process and reports the outcome on stdout, then exits.
 * Used by boot-guard tests: a boot that fails half-way leaves DB/Redis/BullMQ handles open, which would keep the
 * Jest process alive, so it must never happen inside the test process itself. Env comes from the parent.
 */
import { createTestApp } from './app';

createTestApp()
  .then(async (app) => {
    console.log('BOOT_OK');
    await app.close();
    process.exit(0);
  })
  .catch((error: Error) => {
    console.log(`BOOT_ERROR: ${error.message}`);
    process.exit(1);
  });
