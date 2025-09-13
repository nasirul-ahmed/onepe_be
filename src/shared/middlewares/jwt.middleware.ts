import { Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { CMSAuthService } from 'src/modules/cms/services/cms-auth.service';
import { JWTService } from 'src/modules/jwt/jwt.service';

@Injectable()
export class JwtMiddleware implements NestMiddleware {
  constructor(
    private readonly jwtService: JWTService,
    private readonly cmsAuthService: CMSAuthService,
  ) {}

  async use(req: Request, _: Response, next: NextFunction) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) return next();

    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Invalid Authorization header');
    }

    try {
      // First try to verify as regular user token
      const decoded = await this.jwtService.verifyJwt(token);
      (req as any).authUser = decoded; // attach to request
      console.log('JwtMiddleware - Regular user token verified:', decoded);
    } catch (err) {
      // If regular token validation fails, try CMS token validation
      try {
        const cmsUser = await this.cmsAuthService.validateCMSToken(token);
        (req as any).cmsUser = cmsUser; // attach CMS user to request
        console.log('JwtMiddleware - CMS token verified:', cmsUser);
      } catch (cmsErr) {
        // If both fail, throw the original error
        console.log('JwtMiddleware - Both token validations failed:', err.message, cmsErr.message);
        throw new UnauthorizedException(err.message);
      }
    }

    next();
  }
}
