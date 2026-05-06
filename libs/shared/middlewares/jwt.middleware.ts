import { JWTService } from '@modules/jwt/jwt.service';
import { LocalCacheService } from '@modules/local-cache/localCache.service';
import { SessionService } from '@modules/session/session.service';
import { UsersService } from '@modules/users/users.service';
import { MonitoringService } from '@monitoring';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants';
import { UserStatus } from '@shared/enums/user-enums';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { AuthUser } from '@shared/interfaces/AuthUser';
import { ISession } from '@shared/interfaces/ISession';
import { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    export interface Request {
      user?: AuthUser;
      authError?: Error;
    }
  }
}

@Injectable()
export class JwtMiddleware implements NestMiddleware {
  private readonly TOKEN_VERSION_CACHE_TTL = 60 * 60 * 24; // 24 hours

  constructor(
    private readonly jwtService: JWTService,
    private readonly userService: UsersService,
    private readonly monitoring: MonitoringService,
    private readonly sessionService: SessionService,
    private readonly localCacheService: LocalCacheService,
  ) {}

  async use(req: Request, res: Response, next: NextFunction) {
    try {
      const token = this.getTokenFromHeader(req);

      if (token) {
        if (req.header['internal-only']) {
          // const internalSecret = this.internalConfigService.getInternalSecret();
          // req.user = await this.jwtService.verifyJwt(token, internalSecret);
        } else {
          const payload = await this.jwtService.verifyJwt(token);
          const session = await this.sessionService.get(payload.id, payload.sessionId);
          if (!session) {
            req.authError = new NotAuthenticatedClientError({
              context: this,
              message: 'Session has been revoked or expired.',
              code: ErrorCodes.TOKEN_EXPIRED,
            });

            return next();
          }

          const mismatchTokenVersion = await this.validateTokenVersion(session);
          if (mismatchTokenVersion) {
            req.authError = mismatchTokenVersion;
            return next();
          }

          req.user = payload;
        }
      }
    } catch (error) {
      req.authError = error as Error;
    }

    next();
  }

  getTokenFromHeader(req: Request): string | null {
    const authHeader = req.headers.authorization;

    if (authHeader && (authHeader.startsWith('Bearer ') || authHeader.startsWith('Token '))) {
      return authHeader.substring(7);
    }
    return null;
  }

  private async validateTokenVersion(session: ISession): Promise<Error | null> {
    const redisKey = `token:version:${session.userId}`;

    let storedVersion = await this.localCacheService.getCache<number>(redisKey);

    if (storedVersion === null || storedVersion === undefined) {
      const user = await this.userService.findById(session.userId, ['id', 'tokenVersion', 'status']);

      if (!user) {
        this.monitoring.warn('Token rejected — user not found', {
          context: 'JwtMiddleware.validateTokenVersion',
          data: { userId: session.userId },
        });
        return new NotAuthenticatedClientError({
          context: this,
          message: 'Session expired. Please login again.',
          code: ErrorCodes.TOKEN_EXPIRED,
        });
      }

      if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.INACTIVE) {
        return new NotAuthenticatedClientError({
          context: this,
          message: 'Account is not active.',
          code: ErrorCodes.USER_NOT_ACTIVE,
        });
      }

      await this.localCacheService.setCache({
        key: redisKey,
        data: user.tokenVersion,
        expire: this.TOKEN_VERSION_CACHE_TTL,
      });

      storedVersion = user.tokenVersion;
    }

    // Version mismatch — user logged out or token invalidated
    if (session.tokenVersion !== storedVersion) {
      this.monitoring.warn('Token rejected — version mismatch', {
        context: 'JwtMiddleware.validateTokenVersion',
        data: {
          userId: session.userId,
          tokenVersion: session.tokenVersion,
          storedVersion,
        },
      });
      return new NotAuthenticatedClientError({
        context: 'JwtMiddleware',
        message: 'Session expired. Please login again.',
        code: ErrorCodes.TOKEN_EXPIRED,
      });
    }

    return null;
  }
}
