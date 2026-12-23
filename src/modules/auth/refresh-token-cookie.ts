import type { CookieSerializeOptions } from '@fastify/cookie';
import { SESSION_SLIDING_DAYS } from '@modules/session/session.service';

export const REFRESH_TOKEN_COOKIE = 'refreshToken';

/**
 * Matches the session's sliding lifetime (90 days); re-set on every refresh, so the cookie slides with the session.
 * @fastify/cookie takes maxAge in SECONDS (Express took milliseconds).
 */
export const REFRESH_TOKEN_MAX_AGE_SECONDS = SESSION_SLIDING_DAYS * 24 * 60 * 60;

/**
 * Attributes shared by setting and clearing the refresh-token cookie. A browser only deletes a
 * cookie when path and domain match the ones it was set with, so both calls must use these.
 */
export function refreshTokenCookieBaseOptions(): CookieSerializeOptions {
  return {
    httpOnly: true,
    // Existing debt: read from process.env here instead of a config class (see nestjs-typescript.md).
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    domain: process.env.COOKIE_DOMAIN || undefined,
  };
}

export function refreshTokenCookieOptions(): CookieSerializeOptions {
  return { ...refreshTokenCookieBaseOptions(), maxAge: REFRESH_TOKEN_MAX_AGE_SECONDS };
}
