import { SessionPlatform } from '@modules/database/entities/user-session.entity';

/** What the caller says about itself. Descriptive only: none of it is trusted for authorization. */
export interface ClientInfo {
  platform: SessionPlatform;
  /** True for the Capacitor apps: they get the refresh token in the body, since WebViews can't keep the cookie. */
  native: boolean;
  deviceId: string | null;
  deviceName: string | null;
  appVersion: string | null;
}

/** Headers the native app sends (onepe_fe_v2 auth storage). A browser sends none of them and is treated as web. */
export const CLIENT_HEADERS = {
  platform: 'x-client-platform', // android | ios
  deviceId: 'x-device-id', // generated on first launch, kept in secure storage
  deviceName: 'x-device-name',
  appVersion: 'x-app-version',
} as const;

type Headers = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string | null => {
  const v = Array.isArray(value) ? value[0] : value;
  return v?.trim() ? v.trim() : null;
};

/**
 * A browser is known by its fingerprint, which strangers can share. A phone app must send its own id: rewards trust a
 * phone's id to belong to one phone.
 */
export const deviceIdOf = ({ native, deviceId }: ClientInfo, fingerprint?: string): string | null =>
  deviceId ?? (native ? null : (fingerprint ?? null));

/**
 * Native is declared by an explicit header, never guessed from the User-Agent. Claiming native only changes where the
 * refresh token is delivered (body instead of an httpOnly cookie) for the caller's own session.
 */
export function readClientInfo(headers: Headers, fallbackDeviceId?: string): ClientInfo {
  const declared = first(headers[CLIENT_HEADERS.platform])?.toLowerCase();
  const platform =
    declared === SessionPlatform.ANDROID || declared === SessionPlatform.IOS ? declared : SessionPlatform.WEB;
  return {
    platform,
    native: platform !== SessionPlatform.WEB,
    deviceId: first(headers[CLIENT_HEADERS.deviceId]) ?? fallbackDeviceId ?? null,
    deviceName: first(headers[CLIENT_HEADERS.deviceName]) ?? first(headers['user-agent']),
    appVersion: first(headers[CLIENT_HEADERS.appVersion]),
  };
}
