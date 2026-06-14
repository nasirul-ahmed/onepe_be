import { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { ZodType } from 'zod';

export class ZodValidationPipe<T = unknown> implements PipeTransform {
  constructor(private schema: ZodType<T>) {}

  transform(value: unknown, metadata: ArgumentMetadata): T {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      throw new NotValidClientError({
        context: `ZodValidationPipe:${metadata.type}`,
        message: 'Validation failed',
        public: {
          errors: result.error.issues.map((issue) => ({
            property: issue.path.join('.'),
            message: issue.message,
          })),
        },
      });
    }

    return result.data;
  }
}
