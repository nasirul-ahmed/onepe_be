import { JWTService } from '@modules/jwt/jwt.service';
import { SessionService } from '@modules/session/session.service';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { AuthUser } from '@shared/interfaces/AuthUser';

interface AuthContextRequest {
  headers: { authorization?: string };
  user?: AuthUser;
  authError?: Error;
}

/**
 * Global guard (APP_GUARD) that resolves WHO is calling and never blocks a request.
 * It sets `request.user` for a valid token with a live session, or `request.authError` otherwise.
 * Enforcement stays in `AuthGuard` (+ `@IsAuthenticated(true)`) and `RolesGuard`, which run after it.
 *
 * Runs as a guard, not a Nest middleware, because under Fastify middleware receives the raw Node
 * request, so anything it sets is invisible to guards and controllers.
 *
 * A session that exists in Redis is valid. Revocation deletes sessions: logout removes one,
 * logoutAllDevices and a suspended/inactive status change remove all of a user's sessions.
 */
@Injectable()
export class AuthContextGuard implements CanActivate {
  constructor(
    private readonly jwtService: JWTService,
    private readonly sessionService: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthContextRequest>();
    const token = this.getTokenFromHeader(req);

    if (!token) return true;

    try {
      const payload = await this.jwtService.verifyJwt(token);
      const session = await this.sessionService.get(payload.id, payload.sessionId);

      if (!session) {
        req.authError = new NotAuthenticatedClientError({
          context: this,
          message: 'Session has been revoked or expired.',
          code: ErrorCodes.TOKEN_EXPIRED,
        });
        return true;
      }

      req.user = payload;
    } catch (error) {
      req.authError = error as Error;
    }

    return true;
  }

  private getTokenFromHeader(req: AuthContextRequest): string | null {
    const authHeader = req.headers?.authorization;

    if (authHeader && (authHeader.startsWith('Bearer ') || authHeader.startsWith('Token '))) {
      return authHeader.substring(7);
    }
    return null;
  }
}
