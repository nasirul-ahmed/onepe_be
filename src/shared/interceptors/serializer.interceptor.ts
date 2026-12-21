import { CallHandler, ClassSerializerInterceptor, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SKIP_SERIALIZATION_KEY } from '@shared/decorators/skip-serialization.decorator';
import { Observable } from 'rxjs';

/**
 * Global serializer: same as Nest's ClassSerializerInterceptor (applies `@Exclude()` and friends),
 * except routes marked `@SkipSerialization()` return their value untouched. Serialization stays
 * on by default, so a route that forgets the decorator is still safe.
 */
@Injectable()
export class SerializerInterceptor extends ClassSerializerInterceptor {
  // The parent declares its reflector as `any`; keep a typed reference for our own lookup.
  constructor(private readonly typedReflector: Reflector) {
    super(typedReflector);
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skip = this.typedReflector.getAllAndOverride<boolean>(SKIP_SERIALIZATION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    return skip ? next.handle() : super.intercept(context, next);
  }
}
