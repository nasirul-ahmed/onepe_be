import { registerAs } from '@nestjs/config';
import * as env from 'env-var';

export interface CmsConfigOptions {
  jwtSecret: string;
  totpKey: string;
  accessValidity: string;
  totpIssuer: string;
}

/**
 * CMS (Phase B) settings. No defaults for the secrets: the CMS must not start with a guessable or shared key.
 * CmsTokenService and the TOTP secret box validate them at boot (length, distinct from JWT_SECRET).
 */
export const getCmsConfigFromEnv = (): CmsConfigOptions => ({
  jwtSecret: env.get('CMS_JWT_SECRET').required().asString(),
  // 32 random bytes, base64. Encrypts TOTP secrets at rest (AES-256-GCM).
  totpKey: env.get('CMS_TOTP_KEY').required().asString(),
  accessValidity: env.get('CMS_ACCESS_VALIDITY').default('15m').asString(),
  totpIssuer: env.get('CMS_TOTP_ISSUER').default('OnePe Admin').asString(),
});

export default registerAs('cms', getCmsConfigFromEnv);
