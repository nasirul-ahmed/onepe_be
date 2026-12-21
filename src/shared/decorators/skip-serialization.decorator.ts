import { SetMetadata } from '@nestjs/common';

export const SKIP_SERIALIZATION_KEY = 'skipSerialization';

/**
 * Opt a route out of the global class-transformer serialization (SerializerInterceptor).
 *
 * Use ONLY on routes whose handler returns an object literal built field by field. Never on a route
 * that can return an entity or anything containing one: the serializer is what applies `@Exclude()`
 * (e.g. `User.password`, `WalletTopups.gatewayResponse`), so skipping it there leaks those fields.
 */
export const SkipSerialization = () => SetMetadata(SKIP_SERIALIZATION_KEY, true);
