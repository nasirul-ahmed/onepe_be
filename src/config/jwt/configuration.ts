import { registerAs } from '@nestjs/config';
import { IJWTConfigOptions } from '@shared/interfaces/IJWTConfigOptions';
import * as env from 'env-var';

export const getJWTConfigFromEnv = (): IJWTConfigOptions => {
  return {
    // No defaults for the signing secrets: a missing or empty value must stop the process at boot
    // rather than silently sign every token with a value that is committed to the repository.
    secret: env.get('JWT_SECRET').required().asString(),
    refreshSecret: env.get('JWT_REFRESH_SECRET').required().asString(),
    // 15 min (Phase A): short, because sessions now last months and the access token is the part a client exposes.
    validity: env.get('JWT_VALIDITY').default('15m').asString(),
    refreshValidity: env.get('JWT_REFRESH_VALIDITY').default('7d').asString(),
    disableDupCheck: env.get('DISABLE_DUPLICATE_JWT_CHECK').asBool(),
  };
};

export default registerAs('jwt', getJWTConfigFromEnv);
