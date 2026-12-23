import { registerAs } from '@nestjs/config';
import * as env from 'env-var';

export const getAppConfigFromEnv = () => {
  return {
    env: env.get('NODE_ENV').default('production').asString(),
    port: env.get('PORT').required().default(3000).asPortNumber(),
    feBaseURL: env.get('FE_BASE_URL').default('https://onepe.netbitstudio.com').asString(),
    // OTP_DEV_BYPASS=true stores the fixed dev OTP 123456. Refused at boot outside development/test (OTPService).
    otpDevBypass: env.get('OTP_DEV_BYPASS').default('false').asString().trim().toLowerCase() === 'true',
  };
};

export default registerAs('app', getAppConfigFromEnv);
