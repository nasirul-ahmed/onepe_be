import { registerAs } from '@nestjs/config';
import * as env from 'env-var';

export const getAppConfigFromEnv = () => {
  return {
    env: env.get('NODE_ENV').default('production').asString(),
    port: env.get('PORT').required().default(8000).asPortNumber(),
  };
};

export default registerAs('app', getAppConfigFromEnv);
