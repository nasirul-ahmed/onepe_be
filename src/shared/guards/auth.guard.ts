import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTHENTICATED_KEY } from '@shared/decorators/is-authenticated.decorator';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import type { FastifyRequest } from 'fastify';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(executionContext: ExecutionContext): Promise<boolean> {
    const req = executionContext.switchToHttp().getRequest<FastifyRequest>();

    const { authError, user } = req;

    const handler = executionContext.getHandler();
    const controller = executionContext.getClass();

    const isAuth: boolean | undefined = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_KEY, [
      handler,
      controller,
    ]);

    if (isAuth) {
      if (authError) throw authError;
      if (!user) throw new NotAuthenticatedClientError({ context: this, message: 'User not authenticated' });
    }

    return true;
  }
}
