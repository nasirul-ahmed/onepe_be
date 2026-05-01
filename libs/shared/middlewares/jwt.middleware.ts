import { JWTService } from '@modules/jwt/jwt.service';
import { LocalCacheService } from '@modules/local-cache/localCache.service';
import { UsersService } from '@modules/users/users.service';
import { MonitoringService } from '@monitoring';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants';
import { UserStatus } from '@shared/enums/user-enums';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { AuthUser } from '@shared/interfaces/AuthUser';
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
  constructor(
    private readonly jwtService: JWTService,
    private readonly userService: UsersService,
    private readonly monitoring: MonitoringService,
    private readonly localCacheService: LocalCacheService,
    // @InjectRepository(User) private readonly userRepository: Repository<User>,
    // private readonly internalConfigService: InternalConfigService,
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

          const mismatchTokenVersion = await this.validateTokenVersion(payload);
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

  private async validateTokenVersion(payload: AuthUser): Promise<Error | null> {
    const redisKey = `token:version:${payload.id}`;

    let storedVersion = await this.localCacheService.getCache<number>(redisKey);

    // Cache miss — check DB
    if (storedVersion === null || storedVersion === undefined) {
      const user = await this.userService.findById(payload.id, ['id', 'tokenVersion', 'status']);

      // check if user deleted
      if (!user) {
        this.monitoring.warn('Token rejected — user not found', {
          context: 'JwtMiddleware.validateTokenVersion',
          data: { userId: payload.id },
        });
        return new NotAuthenticatedClientError({
          context: this,
          message: 'Session expired. Please login again.',
          code: ErrorCodes.TOKEN_EXPIRED,
        });
      }

      // Account inactive or banned
      if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.INACTIVE) {
        return new NotAuthenticatedClientError({
          context: this,
          message: 'Account is not active.',
          code: ErrorCodes.USER_NOT_ACTIVE,
        });
      }

      // Warm Redis — next request skips DB
      await this.localCacheService.setCache({
        key: redisKey,
        data: user.tokenVersion,
        expire: 60 * 60 * 24, // 24h
      });

      storedVersion = user.tokenVersion;
    }

    // Version mismatch — user logged out or token invalidated
    if (payload.tokenVersion !== storedVersion) {
      this.monitoring.warn('Token rejected — version mismatch', {
        context: 'JwtMiddleware.validateTokenVersion',
        data: {
          userId: payload.id,
          tokenVersion: payload.tokenVersion,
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
