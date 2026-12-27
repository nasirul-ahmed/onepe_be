import { PlatformBootstrap } from '@bootstrap/bootstrap';
import { restrictOrigins } from '@bootstrap/cors';
import { AppConfigService } from '@configuration/app';
import fastifyCookie from '@fastify/cookie';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { AppModule } from '../../../src/app.module';

/**
 * Boots the real AppModule on Fastify, configured like `src/main.ts` + `PlatformBootstrap.run`:
 * rawBody, the same JSON/urlencoded body parsers and origin rules, the cookie plugin and the global validation pipe.
 * It does not listen on a port; send requests with `app.inject(...)`.
 *
 * Everything else is real: Postgres (onepe_test), Redis (test DB), BullMQ worker, guards. Crons are
 * registered but stopped; tests invoke the scheduler methods directly.
 */
export async function createTestApp(): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ bodyLimit: 1_048_576, logger: false }),
    { rawBody: true, logger: ['error'] },
  );

  // Reuse the production parser registration instead of copying it (it is private only at compile time).
  (new PlatformBootstrap() as unknown as { registerBodyParsers(a: NestFastifyApplication): void }).registerBodyParsers(
    app,
  );
  restrictOrigins(app, app.get(AppConfigService));
  await app.register(fastifyCookie);
  app.useGlobalPipes(createValidationPipe());

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  // Crons would fire at wall-clock boundaries in the middle of a test. Tests call the scheduler methods
  // themselves (e.g. ServiceOrderScheduler.pollPendingOrders) so every step is explicit and deterministic.
  for (const job of app.get(SchedulerRegistry).getCronJobs().values()) job.stop();

  return app;
}
