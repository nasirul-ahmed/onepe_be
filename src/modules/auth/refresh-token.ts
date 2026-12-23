/**
 * LEGACY refresh token format (before Phase A): `<userId>.<sessionId>`. New tokens are opaque (SessionService); this
 * parser only recognises old ones so AuthService can upgrade them on their next refresh. Remove 30 days after deploy.
 *
 * Format: `<userId>.<sessionId>`.
 *
 * The Redis session lives at `session:{userId}:{sessionId}`, so the server needs both to find it. Carrying the
 * user id in the token lets /auth/refresh work from the cookie alone. The session id (a random nanoid) remains
 * the secret part: a user id by itself unlocks nothing. Neither part ever contains a dot.
 */
const SEPARATOR = '.';
const PART = /^[A-Za-z0-9_-]+$/;

export function composeRefreshToken(userId: string, sessionId: string): string {
  return `${userId}${SEPARATOR}${sessionId}`;
}

export function parseRefreshToken(token: string | undefined | null): { userId: string; sessionId: string } | null {
  if (!token || token.length > 256) return null;
  const parts = token.split(SEPARATOR);
  if (parts.length !== 2 || !PART.test(parts[0]) || !PART.test(parts[1])) return null;
  return { userId: parts[0], sessionId: parts[1] };
}
