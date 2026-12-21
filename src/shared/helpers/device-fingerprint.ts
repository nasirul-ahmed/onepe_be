import { IAsyncStorageData } from '@core/async-storage';
import * as crypto from 'crypto';

// ip and userAgent come from request headers and can be missing (clients without a User-Agent).
// Missing values become '' and are dropped by filter(Boolean), so fingerprints for requests that
// do send them stay identical to before (stored sessions compare them for new-device detection).
export function generateDeviceFingerprint(data: Partial<IAsyncStorageData>): string {
  const components = [
    (data.ip ?? '').split('.').slice(0, 2).join('.'), // Network subnet
    (data.userAgent ?? '').split(' ').slice(0, 3).join(' '), // Browser/OS info
    data.platform,
    data.os,
    data.deviceType,
  ].filter(Boolean);

  const raw = components.join('|');
  return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 16);
}
