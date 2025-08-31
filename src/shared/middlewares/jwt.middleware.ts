import { Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { JWTService } from 'src/modules/jwt/jwt.service';

@Injectable()
export class JwtMiddleware implements NestMiddleware {
  constructor(private readonly jwtService: JWTService) {}

  async use(req: Request, _: Response, next: NextFunction) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) return next();

    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Invalid Authorization header');
    }

    try {
      const decoded = await this.jwtService.verifyJwt(token);
      (req as any).authUser = decoded; // attach to request
    } catch (err) {
      throw new UnauthorizedException(err.message);
    }

    next();
  }
}
