import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { CMSAuthService } from '../../modules/cms/services/cms-auth.service';

@Injectable()
export class CMSMiddleware implements NestMiddleware {
  constructor(private readonly cmsAuthService: CMSAuthService) {}

  async use(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    console.log('CMSMiddleware - authHeader:', authHeader);

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      console.log('CMSMiddleware - extracted token:', token.substring(0, 20) + '...');

      try {
        // Check if this might be a CMS token by trying to validate it
        const cmsUser = await this.cmsAuthService.validateCMSToken(token);
        console.log('CMSMiddleware - CMS user validated:', cmsUser);
        (req as any).cmsUser = cmsUser;
      } catch (error) {
        // Not a valid CMS token, ignore error
        // Regular user middleware will handle user tokens
        console.log('CMSMiddleware - CMS token validation failed:', error.message);
      }
    }

    next();
  }
}
