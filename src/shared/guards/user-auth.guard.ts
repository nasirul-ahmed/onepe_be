import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { USER_AUTH_KEY } from '@shared/decorators/auth.decorator';
import { NotAuthorizedClientError } from '@shared/errors/client/not-authorized.error';

@Injectable()
export class UserAuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isUserAuth = this.reflector.getAllAndOverride<boolean>(USER_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!isUserAuth) {
      return true; // No user auth required
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // Check if user is authenticated
    if (!user) {
      throw new NotAuthorizedClientError({
        context: this,
        message: 'User authentication required',
      });
    }

    // Check if it's a regular user (not CMS user)
    if (user.role && user.role !== 'user') {
      throw new NotAuthorizedClientError({
        context: this,
        message: 'Regular user access required',
      });
    }

    return true;
  }
}
