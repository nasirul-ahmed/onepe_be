import type { AppConfigService } from '@configuration/app';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';

/** The installed Android and iOS apps load their pages from these. */
const NATIVE_APP_ORIGINS = ['https://localhost', 'capacitor://localhost'];

/** Every method the controllers use. The plugin's own default leaves out PUT, PATCH and DELETE. */
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * Only our own sites and apps may call the API from a browser (M12.3).
 *
 * CORS alone only stops another site from reading the answer; the request itself could still run. So a request that
 * names any other origin is refused before it reaches a route. Requests without an Origin header (payment webhooks,
 * health checks, servers) are not browsers on another site and are left to the usual sign-in and signature checks.
 */
export function restrictOrigins(app: NestFastifyApplication, config: AppConfigService): void {
  const listed = new Set([...config.corsOrigins, ...NATIVE_APP_ORIGINS]);
  const isAllowed = (origin: string) => listed.has(origin) || (config.env === 'development' && isThisMachine(origin));

  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', async (request, reply) => {
      const { origin } = request.headers;
      if (!origin || isAllowed(origin) || isSameHost(origin, request)) return;
      return reply.code(403).send({ code: 403, message: 'This site is not allowed to use the API.' });
    });

  app.enableCors({
    credentials: true,
    methods: METHODS,
    origin: (origin, answer) => answer(null, !!origin && isAllowed(origin)),
    maxAge: 600,
  });
}

/** The app or admin started on this computer, on whichever port was free. Development only. */
function isThisMachine(origin: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/** A page served from the API's own address, such as the admin app behind the same proxy. */
function isSameHost(origin: string, request: FastifyRequest): boolean {
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false; // "null" or malformed
  }
}
