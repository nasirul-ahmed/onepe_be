import { JWTConfigService } from '@configuration/jwt';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthUser } from '@shared/interfaces/AuthUser';
import { createSecretKey, KeyObject } from 'crypto';
import { sign, TokenExpiredError, verify } from 'jsonwebtoken';

/**
 * Audience of user-app access tokens. The CMS (Phase B) will sign `aud: cms`, so a token for one can never be used
 * on the other. Tokens issued before this claim existed fail verification; the client then refreshes.
 */
export const APP_AUDIENCE = 'app';

@Injectable()
export class JWTService {
  /**
   * HMAC keys built once. Given a string secret, jsonwebtoken 9 first tries to parse it as a public/private key,
   * which throws and is caught on every sign/verify; a secret KeyObject skips that (measured ~4% of request CPU).
   */
  private readonly accessKey: KeyObject;
  private readonly refreshKey: KeyObject;

  constructor(private readonly jwtConfigService: JWTConfigService) {
    this.accessKey = createSecretKey(Buffer.from(this.jwtConfigService.secret, 'utf8'));
    this.refreshKey = createSecretKey(Buffer.from(this.jwtConfigService.refreshSecret, 'utf8'));
  }

  public generateToken(data: any, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.accessKey, { expiresIn, audience: APP_AUDIENCE });
  }

  public generateRefreshToken(data: AuthUser, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.refreshKey, { expiresIn });
  }

  public async verifyJwt(token: string, key: KeyObject = this.accessKey): Promise<AuthUser> {
    // Only access tokens carry an audience; refresh JWTs (unused since Phase A) are verified without one.
    const options = key === this.accessKey ? { audience: APP_AUDIENCE } : {};
    return new Promise<AuthUser>((resolve, reject) => {
      verify(token, key, options, (err, decoded) => {
        if (err) {
          reject(
            err instanceof TokenExpiredError
              ? new UnauthorizedException('Token expired')
              : new UnauthorizedException('Invalid token'),
          );
          return;
        }

        resolve(decoded as AuthUser);
      });
    });
  }

  public async verifyRefreshToken(token: string): Promise<AuthUser> {
    return this.verifyJwt(token, this.refreshKey);
  }
}
