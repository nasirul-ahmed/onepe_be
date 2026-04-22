import { JWTService } from '@modules/jwt/jwt.service';
import { Injectable, NestMiddleware } from '@nestjs/common';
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
    // private readonly internalConfigService: InternalConfigService,
  ) {}

  async use(req: Request, res: Response, next: NextFunction) {
    try {
      const token = this.getTokenFromHeader(req);

      console.log('token', token);
      if (token) {
        if (req.header['internal-only']) {
          // const internalSecret = this.internalConfigService.getInternalSecret();
          // req.user = await this.jwtService.verifyJwt(token, internalSecret);
        } else {
          req.user = await this.jwtService.verifyJwt(token);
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
}
