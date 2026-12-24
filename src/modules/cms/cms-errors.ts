import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '@shared/constants';
import { ClientError } from '@shared/errors/client/client.error';

/**
 * CMS client errors. Wrong passwords and codes are 400, not 401: 401 means only "your access token is no good,
 * refresh or sign in again", which the admin app acts on automatically.
 */
export function cmsError(code: ErrorCode, httpCode: number = HttpStatus.BAD_REQUEST, message?: string): ClientError {
  return new ClientError({ context: 'CMS', code, httpCode, message });
}
