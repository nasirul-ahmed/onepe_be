import { CmsConfigService } from '@configuration/cms';
import { CmsSessionRevokeReason } from '@modules/database/entities/cms-session.entity';
import { CMSUser } from '@modules/database/entities/cms-user.entity';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants';
import { CMSStatus } from '@shared/enums/cms-enums';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { CmsActor, CmsAuditService } from './cms-audit.service';
import { cmsError } from './cms-errors';
import { CmsSessionService } from './cms-session.service';
import { CmsChallengeClaims, CmsTokenService } from './cms-token.service';
import { CmsUserView, toCmsUserView } from './cms-users.service';
import { SecretBox } from './secret-box';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp';

/** Wrong passwords or codes in a row before the account locks. */
export const CMS_MAX_FAILED_LOGINS = 5;
export const CMS_LOCKOUT_MINUTES = 15;

/** Compared against when the email is unknown, so a miss takes as long as a wrong password. */
const DUMMY_HASH = '$2b$12$CTNtBJlA/u1tG0gSVfPna.28/Iw9Q5wE04U8VGMGgKBjLbbiJmek.';

export interface LoginChallenge {
  /** `enrol`: show the QR step first; `verify`: ask for the 6-digit code. */
  step: 'enrol' | 'verify';
  challengeToken: string;
}

export interface CmsLoginResult {
  accessToken: string;
  refreshToken: string;
  user: CmsUserView;
}

export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
}

/**
 * CMS sign-in (Phase B): email + password, then a TOTP code. TOTP is mandatory; an account without it enrols during
 * its first sign-in. Failed passwords and failed codes share one counter: 5 in a row lock the account for 15 min.
 */
@Injectable()
export class CmsAuthService {
  private readonly box: SecretBox;

  constructor(
    @InjectRepository(CMSUser) private readonly users: Repository<CMSUser>,
    private readonly tokens: CmsTokenService,
    private readonly sessions: CmsSessionService,
    private readonly audit: CmsAuditService,
    private readonly config: CmsConfigService,
    private readonly monitor: MonitoringService,
  ) {
    this.box = new SecretBox(config.totpKey); // throws at boot on a bad key
  }

  async login(emailInput: string, password: string, ctx: RequestContext): Promise<LoginChallenge> {
    const email = (emailInput ?? '').trim().toLowerCase();
    const user = await this.users.findOne({ where: { email } });
    const actor: CmsActor = { id: user?.id ?? null, email, ...ctx };

    if (!user) {
      await bcrypt.compare(password ?? '', DUMMY_HASH);
      await this.audit.record(actor, {
        action: 'auth.login_failed',
        entityType: 'cms_user',
        after: { reason: 'unknown_email' },
      });
      throw cmsError(ErrorCodes.CMS_INVALID_CREDENTIALS);
    }
    await this.assertNotLocked(user.id);

    const passwordOk = await bcrypt.compare(password ?? '', user.password);
    if (!passwordOk || user.status !== CMSStatus.ACTIVE) {
      if (!passwordOk) await this.registerFailure(user.id);
      await this.audit.record(actor, {
        action: 'auth.login_failed',
        entityType: 'cms_user',
        entityId: user.id,
        after: { reason: passwordOk ? `status_${user.status}` : 'wrong_password' },
      });
      // Same answer for a wrong password and a disabled account: the caller learns nothing about the account.
      throw cmsError(ErrorCodes.CMS_INVALID_CREDENTIALS);
    }

    const step = user.totpEnabledAt ? 'verify' : 'enrol';
    return { step, challengeToken: this.tokens.signChallenge({ sub: user.id, step }) };
  }

  /** First sign-in only: creates the TOTP secret and returns it for the QR code. Calling again replaces it. */
  async startEnrolment(challengeToken: string): Promise<{ otpauthUri: string; secret: string }> {
    const challenge = this.readChallenge(challengeToken, 'enrol');
    const user = await this.activeUserOrFail(challenge.sub);
    if (user.totpEnabledAt) throw cmsError(ErrorCodes.CMS_TOTP_ALREADY_ENROLLED, HttpStatus.CONFLICT);

    const secret = generateTotpSecret();
    await this.users.update({ id: user.id }, { totpSecretEnc: this.box.seal(secret), totpLastStep: null });
    return { otpauthUri: otpauthUri(this.config.totpIssuer, user.email, secret), secret };
  }

  /** Second factor: confirms enrolment (first time) or verifies the code, then starts the session. */
  async verifyCode(challengeToken: string, code: string, ctx: RequestContext): Promise<CmsLoginResult> {
    const challenge = this.readChallenge(challengeToken);
    const user = await this.activeUserOrFail(challenge.sub);
    await this.assertNotLocked(user.id);
    const actor: CmsActor = { id: user.id, email: user.email, role: user.role, ...ctx };

    // The challenge must match the account's current state: a reset between the two steps invalidates it.
    const enrolling = challenge.step === 'enrol';
    if (enrolling === !!user.totpEnabledAt || !user.totpSecretEnc) {
      throw cmsError(ErrorCodes.CMS_CHALLENGE_INVALID, HttpStatus.BAD_REQUEST);
    }

    const lastStep = user.totpLastStep === null ? null : Number(user.totpLastStep);
    const step = verifyTotp(this.box.open(user.totpSecretEnc), code ?? '', lastStep);
    if (step === null) {
      await this.registerFailure(user.id);
      await this.audit.record(actor, {
        action: 'auth.login_failed',
        entityType: 'cms_user',
        entityId: user.id,
        after: { reason: 'wrong_totp' },
      });
      throw cmsError(ErrorCodes.CMS_TOTP_INVALID);
    }

    // Conditional on the step moving forward: of two concurrent requests with the same code, exactly one wins.
    const claimed = await this.users
      .createQueryBuilder()
      .update(CMSUser)
      .set({
        totpLastStep: String(step),
        totpEnabledAt: () => 'COALESCE("totpEnabledAt", now())',
        failedLoginCount: 0,
        lockedUntil: null,
        lastLogin: () => 'now()',
      })
      .where('id = :id AND ("totpLastStep" IS NULL OR "totpLastStep" < :step)', { id: user.id, step })
      .execute();
    if (!claimed.affected) throw cmsError(ErrorCodes.CMS_TOTP_INVALID);

    const { session, refreshToken } = await this.sessions.create(user.id, ctx.ip, ctx.userAgent);
    if (enrolling)
      await this.audit.record(actor, { action: 'auth.totp_enrolled', entityType: 'cms_user', entityId: user.id });
    await this.audit.record(actor, { action: 'auth.login', entityType: 'cms_session', entityId: session.id });

    const fresh = await this.users.findOneByOrFail({ id: user.id });
    return {
      accessToken: this.tokens.signAccess({ sub: user.id, sid: session.id }),
      refreshToken,
      user: toCmsUserView(fresh),
    };
  }

  async refresh(refreshToken: string | undefined): Promise<{ accessToken: string; refreshToken: string }> {
    if (!refreshToken) throw cmsError(ErrorCodes.CMS_SESSION_INVALID, HttpStatus.UNAUTHORIZED);
    const rotated = await this.sessions.rotate(refreshToken);
    if (!('session' in rotated)) {
      if (rotated.reason === 'reuse_detected') {
        this.monitor.warn('CMS refresh token reuse detected; session revoked', { context: CmsAuthService.name });
      }
      throw cmsError(ErrorCodes.CMS_SESSION_INVALID, HttpStatus.UNAUTHORIZED);
    }
    const { session } = rotated;
    const user = await this.users.findOne({ where: { id: session.cmsUserId } });
    if (!user || user.status !== CMSStatus.ACTIVE) {
      await this.sessions.revoke(session.id, CmsSessionRevokeReason.USER_CHANGED);
      throw cmsError(ErrorCodes.CMS_SESSION_INVALID, HttpStatus.UNAUTHORIZED);
    }
    return {
      accessToken: this.tokens.signAccess({ sub: user.id, sid: session.id }),
      refreshToken: rotated.refreshToken,
    };
  }

  async logout(sessionId: string, actor: CmsActor): Promise<void> {
    await this.sessions.revoke(sessionId, CmsSessionRevokeReason.LOGOUT);
    await this.audit.record(actor, { action: 'auth.logout', entityType: 'cms_session', entityId: sessionId });
  }

  private readChallenge(token: string, expected?: CmsChallengeClaims['step']): CmsChallengeClaims {
    let claims: CmsChallengeClaims;
    try {
      claims = this.tokens.verifyChallenge(token ?? '');
    } catch {
      throw cmsError(ErrorCodes.CMS_CHALLENGE_INVALID);
    }
    if (expected && claims.step !== expected) throw cmsError(ErrorCodes.CMS_CHALLENGE_INVALID);
    return claims;
  }

  private async activeUserOrFail(id: string): Promise<CMSUser> {
    const user = await this.users.findOne({ where: { id } });
    if (!user || user.status !== CMSStatus.ACTIVE) throw cmsError(ErrorCodes.CMS_CHALLENGE_INVALID);
    return user;
  }

  /** Compared with the database clock. */
  private async assertNotLocked(id: string): Promise<void> {
    const row: { locked: boolean }[] = await this.users.query(
      `SELECT ("lockedUntil" IS NOT NULL AND "lockedUntil" > now()) AS locked FROM cms_users WHERE id = $1`,
      [id],
    );
    if (row[0]?.locked) throw cmsError(ErrorCodes.CMS_ACCOUNT_LOCKED, HttpStatus.TOO_MANY_REQUESTS);
  }

  /** One atomic UPDATE: concurrent failures all count, and the fifth locks the account and resets the counter. */
  private async registerFailure(id: string): Promise<void> {
    await this.users.query(
      `UPDATE cms_users
          SET "failedLoginCount" = CASE WHEN "failedLoginCount" + 1 >= $2 THEN 0 ELSE "failedLoginCount" + 1 END,
              "lockedUntil" = CASE WHEN "failedLoginCount" + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE "lockedUntil" END
        WHERE id = $1`,
      [id, CMS_MAX_FAILED_LOGINS, CMS_LOCKOUT_MINUTES],
    );
  }
}
