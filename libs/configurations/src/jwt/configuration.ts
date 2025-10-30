import { registerAs } from '@nestjs/config';
import { IJWTConfigOptions } from '@shared/interfaces/IJWTConfigOptions';
import * as env from 'env-var';

export const getJWTConfigFromEnv = (): IJWTConfigOptions => {
  return {
    secret: env.get('JWT_SECRET').required().default('p3r6ectioni5t').asString(),
    validity: env.get('JWT_VALIDITY').required().default('7d').asString(),
    adminSecret: env.get('ADMIN_JWT_SECRET').default('no_token').asString(),
    disableDupCheck: env.get('DISABLE_DUPLICATE_JWT_CHECK').asBool(),
  };
};

export default registerAs('jwt', getJWTConfigFromEnv);
