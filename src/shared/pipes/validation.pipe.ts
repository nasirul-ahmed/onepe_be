import { ValidationError, ValidationPipe, ValidationPipeOptions } from '@nestjs/common';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';

/**
 * One error shape for every validation failure: 422 `{ code: 2007, message, errors }`.
 * ParseArrayPipe calls the factory with a plain string instead of ValidationError[].
 */
export const validationExceptionFactory = (errors: ValidationError[] | string) =>
  typeof errors === 'string'
    ? new NotValidClientError({ context: ValidationPipe.name, message: errors })
    : new NotValidClientError({ context: ValidationPipe.name, message: 'Data is not valid.', publicErrors: errors });

/**
 * The project's ValidationPipe. Global in main.ts; also used per route when a route needs stricter
 * options, e.g. `whitelist: true` to strip fields that must never reach an entity (mass assignment)
 * or `forbidNonWhitelisted: true` to reject unknown fields.
 */
export function createValidationPipe(options: ValidationPipeOptions = {}): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    exceptionFactory: validationExceptionFactory,
    ...options,
  });
}
