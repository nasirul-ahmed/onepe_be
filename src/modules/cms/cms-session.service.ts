import { CmsSession, CmsSessionRevokeReason } from '@modules/database/entities/cms-session.entity';
import { CMSUser } from '@modules/database/entities/cms-user.entity';
import { hashToken } from '@modules/session/session.service';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CMSStatus } from '@shared/enums/cms-enums';
import { randomBytes } from 'crypto';
import { Repository } from 'typeorm';

/** A CMS session ends after this long without a refresh... */
export const CMS_SESSION_IDLE_HOURS = 8;
/** ...and this long after login, whatever happens. */
export const CMS_SESSION_ABSOLUTE_HOURS = 24;
/** Same grace as customer sessions: two tabs refreshing at once, or a lost response. */
export const CMS_ROTATION_GRACE_SECONDS = 30;

export type CmsRotateResult =
  | { ok: true; session: CmsSession; refreshToken: string }
  | { ok: false; reason: 'unknown' | 'revoked' | 'expired' | 'reuse_detected' };

function newRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

/**
 * CMS sessions in Postgres. The same rotation model as Phase A's SessionService (conditional UPDATE per step, grace
 * window, reuse revokes), kept separate because the CMS must share no session state with customer auth.
 * All expiry is compared with the database clock.
 */
@Injectable()
export class CmsSessionService {
  constructor(@InjectRepository(CmsSession) private readonly sessions: Repository<CmsSession>) {}

  async create(cmsUserId: string, ip: string | null, userAgent: string | null) {
    const { token, hash } = newRefreshToken();
    const result = await this.sessions
      .createQueryBuilder()
      .insert()
      .into(CmsSession)
      .values({
        cmsUserId,
        refreshTokenHash: hash,
        ip: ip?.slice(0, 64) ?? null,
        userAgent: userAgent?.slice(0, 256) ?? null,
        lastUsedAt: () => 'now()',
        expiresAt: () => `now() + interval '${CMS_SESSION_IDLE_HOURS} hours'`,
        absoluteExpiresAt: () => `now() + interval '${CMS_SESSION_ABSOLUTE_HOURS} hours'`,
      })
      .returning('*')
      .execute();
    const session = this.sessions.create((result.raw as Partial<CmsSession>[])[0]);
    return { session, refreshToken: token };
  }

  async rotate(refreshToken: string): Promise<CmsRotateResult> {
    const presented = hashToken(refreshToken);
    const next = newRefreshToken();

    const rotated = await this.rotateWhere(next.hash, `"refreshTokenHash" = :presented`, presented);
    if (rotated) return { ok: true, session: rotated, refreshToken: next.token };

    const graced = await this.rotateWhere(
      next.hash,
      `"previousTokenHash" = :presented AND "rotatedAt" > now() - make_interval(secs => ${CMS_ROTATION_GRACE_SECONDS})`,
      presented,
    );
    if (graced) return { ok: true, session: graced, refreshToken: next.token };

    const row = await this.sessions
      .createQueryBuilder('s')
      .where(`s."refreshTokenHash" = :presented OR s."previousTokenHash" = :presented`, { presented })
      .getOne();
    if (!row) return { ok: false, reason: 'unknown' };
    if (row.revokedAt) return { ok: false, reason: 'revoked' };
    if (row.refreshTokenHash === presented) return { ok: false, reason: 'expired' };

    await this.revoke(row.id, CmsSessionRevokeReason.REUSE_DETECTED);
    return { ok: false, reason: 'reuse_detected' };
  }

  private async rotateWhere(newHash: string, match: string, presented: string): Promise<CmsSession | null> {
    const result = await this.sessions
      .createQueryBuilder()
      .update(CmsSession)
      .set({
        previousTokenHash: () => `"refreshTokenHash"`,
        refreshTokenHash: newHash,
        rotatedAt: () => 'now()',
        lastUsedAt: () => 'now()',
        expiresAt: () => `LEAST(now() + interval '${CMS_SESSION_IDLE_HOURS} hours', "absoluteExpiresAt")`,
      })
      .where(match, { presented })
      .andWhere(`"revokedAt" IS NULL AND "expiresAt" > now() AND "absoluteExpiresAt" > now()`)
      .returning('*')
      .execute();
    const raw = (result.raw as Partial<CmsSession>[])[0];
    return raw ? this.sessions.create(raw) : null;
  }

  /**
   * For the guard: the session's user, if the session is live and the account active. One indexed join, so a
   * logout, a revoked session or a suspended account takes effect on the next request.
   */
  async activeUser(sessionId: string, cmsUserId: string): Promise<CMSUser | null> {
    const row = await this.sessions
      .createQueryBuilder('s')
      .innerJoinAndSelect('s.cmsUser', 'u')
      .where('s.id = :sessionId AND s."cmsUserId" = :cmsUserId', { sessionId, cmsUserId })
      .andWhere('s."revokedAt" IS NULL AND s."expiresAt" > now() AND s."absoluteExpiresAt" > now()')
      .andWhere('u.status = :active', { active: CMSStatus.ACTIVE })
      .getOne();
    return row?.cmsUser ?? null;
  }

  async revoke(sessionId: string, reason: CmsSessionRevokeReason): Promise<void> {
    await this.sessions
      .createQueryBuilder()
      .update(CmsSession)
      .set({ revokedAt: () => 'now()', revokedReason: reason })
      .where('id = :sessionId AND "revokedAt" IS NULL', { sessionId })
      .execute();
  }

  async revokeAllFor(cmsUserId: string, reason: CmsSessionRevokeReason): Promise<void> {
    await this.sessions
      .createQueryBuilder()
      .update(CmsSession)
      .set({ revokedAt: () => 'now()', revokedReason: reason })
      .where('"cmsUserId" = :cmsUserId AND "revokedAt" IS NULL', { cmsUserId })
      .execute();
  }
}
