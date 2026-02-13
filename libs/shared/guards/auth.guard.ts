import { AuthGuard } from '@nestjs/passport';

export class JwtAuthGuard extends AuthGuard('jwt') {}

// import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
// import { Reflector } from '@nestjs/core';
// import { INTERNAL_ONLY_KEY } from '@shared/decorators/internal-only.decorator';
// import { AUTHENTICATED_KEY } from '@shared/decorators/is-authenticated.decorator';
// import { NotAuthorizedClientError } from '@shared/errors/client/not-authorized.error';
// import { Request } from 'express';

// @Injectable()
// export class AuthGuard implements CanActivate {
//   constructor(private readonly reflector: Reflector) {}

//   async canActivate(executionContext: ExecutionContext): Promise<boolean> {
//     const req = executionContext.switchToHttp().getRequest<Request>();
//     const { authError, authUser } = req as any; // assume you attach user + errors in middleware

//     const handler = executionContext.getHandler();

//     // Check if endpoint requires authentication
//     const isAuth: boolean | undefined = this.reflector.get(AUTHENTICATED_KEY, handler);

//     if (authError && isAuth) {
//       throw authError;
//     }

//     // Check if endpoint is internal only
//     const isInternal = this.reflector.get(INTERNAL_ONLY_KEY, handler);

//     if (isInternal && !authUser?.isAdmin) {
//       throw new NotAuthorizedClientError({ context: this });
//     }

//     return true;
//   }
// }
