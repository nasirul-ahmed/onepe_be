import { CmsConfigService } from '@configuration/cms';
import { JWTConfigService } from '@configuration/jwt';
import { Injectable } from '@nestjs/common';
import { createSecretKey, KeyObject } from 'crypto';
import { sign, verify } from 'jsonwebtoken';

/** Access tokens for the CMS. Customer tokens use `aud: app` and another secret, so neither verifies as the other. */
export const CMS_AUDIENCE = 'cms';
/** Short-lived token between the password step and the TOTP step. Useless anywhere else. */
export const CMS_CHALLENGE_AUDIENCE = 'cms-challenge';
export const CMS_CHALLENGE_TTL_SECONDS = 5 * 60;

export interface CmsAccessClaims {
  sub: string; // cms user id
  sid: string; // cms session id
}

export interface CmsChallengeClaims {
  sub: string;
  /** `enrol`: the account has no confirmed TOTP yet; `verify`: ask for a code. */
  step: 'enrol' | 'verify';
}

@Injectable()
export class CmsTokenService {
  private readonly key: KeyObject;

  constructor(
    private readonly config: CmsConfigService,
    jwtConfig: JWTConfigService,
  ) {
    const secret = config.jwtSecret ?? '';
    // Boot-time refusal (B3): a weak or shared secret would let one audience's tokens be forged from the other's.
    if (secret.length < 32) throw new Error('CMS_JWT_SECRET must be at least 32 characters.');
    if (secret === jwtConfig.secret || secret === jwtConfig.refreshSecret) {
      throw new Error('CMS_JWT_SECRET must differ from JWT_SECRET and JWT_REFRESH_SECRET.');
    }
    this.key = createSecretKey(Buffer.from(secret, 'utf8'));
  }

  signAccess(claims: CmsAccessClaims): string {
    return sign({ sid: claims.sid }, this.key, {
      subject: claims.sub,
      audience: CMS_AUDIENCE,
      expiresIn: this.config.accessValidity as unknown as number,
    });
  }

  signChallenge(claims: CmsChallengeClaims): string {
    return sign({ step: claims.step }, this.key, {
      subject: claims.sub,
      audience: CMS_CHALLENGE_AUDIENCE,
      expiresIn: CMS_CHALLENGE_TTL_SECONDS,
    });
  }

  /** Throws on a bad signature, wrong audience or expiry. */
  verifyAccess(token: string): CmsAccessClaims {
    const decoded = verify(token, this.key, { audience: CMS_AUDIENCE, algorithms: ['HS256'] }) as {
      sub?: string;
      sid?: string;
    };
    if (!decoded.sub || !decoded.sid) throw new Error('Malformed CMS token');
    return { sub: decoded.sub, sid: decoded.sid };
  }

  verifyChallenge(token: string): CmsChallengeClaims {
    const decoded = verify(token, this.key, { audience: CMS_CHALLENGE_AUDIENCE, algorithms: ['HS256'] }) as {
      sub?: string;
      step?: string;
    };
    if (!decoded.sub || (decoded.step !== 'enrol' && decoded.step !== 'verify')) {
      throw new Error('Malformed challenge');
    }
    return { sub: decoded.sub, step: decoded.step };
  }
}
