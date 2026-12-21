import type { FastifyRequest } from 'fastify';
import type { AuthUser } from './AuthUser';

export interface AuthenticatedRequest extends FastifyRequest {
  user?: AuthUser;
}
