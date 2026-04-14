import { registerAs } from '@nestjs/config';
import { IJWTConfigOptions } from '@shared/interfaces/IJWTConfigOptions';
import * as env from 'env-var';

export const getJWTConfigFromEnv = (): IJWTConfigOptions => {
  return {
    secret: env.get('JWT_SECRET').required().default('p3r6ectioni5t').asString(),
    refreshSecret: env.get('JWT_REFRESH_SECRET').required().default('jsjkahdiuahdj').asString(),
    validity: env.get('JWT_VALIDITY').required().default('60m').asString(),
    refreshValidity: env.get('JWT_VALIDITY').required().default('7d').asString(),
    disableDupCheck: env.get('DISABLE_DUPLICATE_JWT_CHECK').asBool(),
  };
};

export default registerAs('jwt', getJWTConfigFromEnv);
