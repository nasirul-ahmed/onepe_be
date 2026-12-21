import { registerDecorator, ValidationArguments, ValidationOptions } from 'class-validator';

type RecordValueType = 'string' | 'boolean' | 'number';

/**
 * The value must be a plain object whose every value has the given primitive type,
 * e.g. `{ push: true, email: false }` for `@IsRecordOf('boolean')`.
 */
export function IsRecordOf(valueType: RecordValueType, validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isRecordOf',
      target: object.constructor,
      propertyName,
      constraints: [valueType],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const [expected] = args.constraints as [RecordValueType];
          if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
          return Object.values(value).every((v) => typeof v === expected);
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} must be an object whose values are all ${args.constraints[0]}`;
        },
      },
    });
  };
}
