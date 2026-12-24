import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes } from '@shared/constants';
import { CMSRole } from '@shared/enums/cms-enums';
import { cmsError } from './cms-errors';
import { CmsRequest } from './cms-request';
import { CmsSessionService } from './cms-session.service';
import { CmsTokenService } from './cms-token.service';
import { CMS_ROLES_KEY } from './cms.decorators';

/**
 * Guards every `/cms/*` route except sign-in. Accepts only a CMS access token (`aud: cms`, CMS_JWT_SECRET) whose
 * session is live and whose account is active, then checks `@CmsRoles`. The role is read from the database on each
 * request, never from the token. Customer tokens fail the signature/audience check here, and CMS tokens fail the
 * customer guard the same way.
 */
@Injectable()
export class CmsAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: CmsTokenService,
    private readonly sessions: CmsSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<CmsRequest>();
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw cmsError(ErrorCodes.CMS_SESSION_INVALID, HttpStatus.UNAUTHORIZED);

    let claims: { sub: string; sid: string };
    try {
      claims = this.tokens.verifyAccess(token);
    } catch {
      throw cmsError(ErrorCodes.CMS_SESSION_INVALID, HttpStatus.UNAUTHORIZED);
    }

    const user = await this.sessions.activeUser(claims.sid, claims.sub);
    if (!user) throw cmsError(ErrorCodes.CMS_SESSION_INVALID, HttpStatus.UNAUTHORIZED);

    const roles = this.reflector.getAllAndOverride<CMSRole[] | undefined>(CMS_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles?.length && !roles.includes(user.role)) throw cmsError(ErrorCodes.CMS_FORBIDDEN, HttpStatus.FORBIDDEN);

    req.cmsUser = user;
    req.cmsSessionId = claims.sid;
    return true;
  }
}
