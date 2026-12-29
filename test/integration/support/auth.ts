import { REFRESH_TOKEN_COOKIE } from '@modules/auth/refresh-token-cookie';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { uniquePhone } from './db';

/**
 * The fixed OTP the backend stores today, in every environment (audit C1).
 * TODO(M7.1): once the dev bypass is behind an explicit flag, enable that flag in setup/test-env.ts.
 */
export const DEV_OTP = '123456';

export const authHeader = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });

export interface LoggedInUser {
  phone: string;
  userId: string;
  accessToken: string;
  refreshCookie?: string;
}

/** Logs in through the real HTTP endpoints: request OTP, then verify it. */
export async function loginAs(
  app: NestFastifyApplication,
  phone: string = uniquePhone(),
  /** Signs in with the Android app on this phone; a browser otherwise. */
  deviceId?: string,
): Promise<LoggedInUser> {
  const requested = await app.inject({
    method: 'POST',
    url: '/auth/request-otp',
    payload: { phone, type: 'phone_verification' },
  });
  if (requested.statusCode !== 200) {
    throw new Error(`request-otp failed: ${requested.statusCode} ${requested.body}`);
  }

  const verified = await app.inject({
    method: 'POST',
    url: '/auth/verify-mobile-otp',
    headers: deviceId ? { 'x-client-platform': 'android', 'x-device-id': deviceId } : {},
    payload: { phone, otp: DEV_OTP },
  });
  if (verified.statusCode !== 200) {
    throw new Error(`verify-mobile-otp failed: ${verified.statusCode} ${verified.body}`);
  }

  const body = verified.json();
  const cookie = verified.cookies.find((c) => c.name === REFRESH_TOKEN_COOKIE);

  return { phone, userId: body.user.id, accessToken: body.accessToken, refreshCookie: cookie?.value };
}
