import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CMS_AUTH_KEY, CMS_ROLE_KEY } from '@shared/decorators/auth.decorator';
import { NotAuthorizedClientError } from '@shared/errors/client/not-authorized.error';

@Injectable()
export class CMSAuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isCMSAuth = this.reflector.getAllAndOverride<boolean>(CMS_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const requiredRoles = this.reflector.getAllAndOverride<string[]>(CMS_ROLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    console.log('CMSAuthGuard - Debug:', {
      isCMSAuth,
      requiredRoles,
      route: context.switchToHttp().getRequest().url,
      method: context.switchToHttp().getRequest().method,
    });

    if (!isCMSAuth && !requiredRoles) {
      console.log('CMSAuthGuard - No CMS auth required, allowing access');
      return true; // No CMS auth required
    }

    const request = context.switchToHttp().getRequest();
    const cmsUser = request.cmsUser; // We'll set this in middleware

    console.log('CMSAuthGuard - CMS User check:', {
      cmsUserExists: !!cmsUser,
      cmsUser: cmsUser ? { id: cmsUser.id, email: cmsUser.email, role: cmsUser.role } : null,
    });

    // Check if CMS user is authenticated
    if (!cmsUser) {
      console.log('CMSAuthGuard - No CMS user found, throwing error');
      throw new NotAuthorizedClientError({
        context: this,
        message: 'CMS authentication required',
      });
    }

    // Check specific roles if required
    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(cmsUser.role)) {
        console.log('CMSAuthGuard - Role check failed:', {
          userRole: cmsUser.role,
          requiredRoles,
        });
        throw new NotAuthorizedClientError({
          context: this,
          message: `CMS role required: ${requiredRoles.join(', ')}`,
        });
      }
    }

    console.log('CMSAuthGuard - Access granted');
    return true;
  }
}
