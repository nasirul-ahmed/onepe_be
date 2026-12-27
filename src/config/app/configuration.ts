import { registerAs } from '@nestjs/config';
import * as env from 'env-var';

/** `https://app.example.com, https://admin.example.com` → exact origins. A typo stops the boot instead of a login. */
function parseOrigins(list: string): string[] {
  return list
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const url = URL.canParse(entry) ? new URL(entry) : null;
      if (!url || !['http:', 'https:'].includes(url.protocol)) {
        throw new Error(`CORS_ORIGINS: "${entry}" is not a web address like https://app.example.com`);
      }
      return url.origin;
    });
}

export const getAppConfigFromEnv = () => {
  const feBaseURL = env.get('FE_BASE_URL').default('https://onepe.netbitstudio.com').asString();
  return {
    env: env.get('NODE_ENV').default('production').asString(),
    port: env.get('PORT').required().default(3000).asPortNumber(),
    feBaseURL,
    // Sites that may call the API from a browser: the app itself, plus any listed here (e.g. the admin's address).
    corsOrigins: [
      ...new Set([...parseOrigins(feBaseURL), ...parseOrigins(env.get('CORS_ORIGINS').default('').asString())]),
    ],
    // The most codes we send in 24 hours, so a script asking for thousands can't run up the SMS bill.
    smsDailyLimit: env.get('SMS_DAILY_LIMIT').default(2000).asIntPositive(),
    // OTP_DEV_BYPASS=true stores the fixed dev OTP 123456. Refused at boot outside development/test (OTPService).
    otpDevBypass: env.get('OTP_DEV_BYPASS').default('false').asString().trim().toLowerCase() === 'true',
  };
};

export default registerAs('app', getAppConfigFromEnv);
