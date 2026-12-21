import type { AuthUser } from './AuthUser';

// Fields AuthContextGuard sets on every request; AuthGuard and controllers read them.
declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
    authError?: Error;
  }
}

export {};
