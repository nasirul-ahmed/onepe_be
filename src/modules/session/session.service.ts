import { CacheService } from '@modules/cache/cache.service';
import { SessionPlatform, SessionRevokeReason, UserSession } from '@modules/database/entities/user-session.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ISession } from '@shared/interfaces/ISession';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { IsNull, Repository } from 'typeorm';

/** Sliding lifetime: a session unused for this long ends. Every refresh moves it forward. */
export const SESSION_SLIDING_DAYS = 90;
/** Hard cap from login, whatever the use: after this an OTP login is needed. */
export const SESSION_ABSOLUTE_DAYS = 365;
/**
 * How long the just-rotated token still works, once. Covers two requests racing to refresh and a refresh response
 * lost on a flaky network; after this, presenting it means it was copied.
 */
export const ROTATION_GRACE_SECONDS = 30;

const LEGACY_SCAN_COUNT = 1000;

export interface NewSessionInput {
  userId: string;
  platform: SessionPlatform;
  deviceId?: string | null;
  deviceName?: string | null;
  appVersion?: string | null;
  /** Reuse this id (legacy upgrade only). */
  id?: string;
}

export type RotateResult =
  | { ok: true; session: UserSession; refreshToken: string }
  | { ok: false; reason: 'unknown' | 'revoked' | 'expired' | 'reuse_detected' };

/** Opaque refresh token: 256 random bits, URL-safe. Never stored; only its SHA-256 hash is. */
function newRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Sessions live in Postgres (`user_sessions`, Phase A). Expiry is always compared with the database clock.
 *
 * The Redis half (`session:{userId}:{sessionId}`) is the pre-Phase-A store, kept read-only so tokens issued before the
 * deploy still work: a legacy refresh token is upgraded to a Postgres session on its next use (A5). It can be removed
 * once the last legacy session has expired (30 days after the deploy).
 */
@Injectable()
export class SessionService {
  constructor(
    @InjectRepository(UserSession) private readonly sessions: Repository<UserSession>,
    private readonly cache: CacheService,
  ) {}

  /** Starts a session; returns it with the only copy of its refresh token. */
  async create(input: NewSessionInput): Promise<{ session: UserSession; refreshToken: string }> {
    const { token, hash } = newRefreshToken();
    const id = input.id ?? randomUUID();
    await this.sessions
      .createQueryBuilder()
      .insert()
      .into(UserSession)
      .values({
        id,
        userId: input.userId,
        refreshTokenHash: hash,
        platform: input.platform,
        deviceId: input.deviceId?.slice(0, 128) ?? null,
        deviceName: input.deviceName?.slice(0, 128) ?? null,
        appVersion: input.appVersion?.slice(0, 32) ?? null,
        lastUsedAt: () => 'now()',
        expiresAt: () => `now() + interval '${SESSION_SLIDING_DAYS} days'`,
        absoluteExpiresAt: () => `now() + interval '${SESSION_ABSOLUTE_DAYS} days'`,
      })
      .execute();
    const session = await this.sessions.findOneByOrFail({ id });
    return { session, refreshToken: token };
  }

  /**
   * Swaps a refresh token for a new one. Each step is one conditional UPDATE, so of two concurrent refreshes with the
   * same token exactly one rotates; the other falls into the grace path (or, outside it, revokes the session).
   */
  async rotate(refreshToken: string): Promise<RotateResult> {
    const presented = hashToken(refreshToken);
    const next = newRefreshToken();

    // 1. The current token.
    const rotated = await this.rotateWhere(next.hash, `"refreshTokenHash" = :presented`, presented);
    if (rotated) return { ok: true, session: rotated, refreshToken: next.token };

    // 2. The token rotated just before: allowed once, within the grace window. Rotating again makes it no longer
    //    "previous", so it cannot be used a second time.
    const graced = await this.rotateWhere(
      next.hash,
      `"previousTokenHash" = :presented AND "rotatedAt" > now() - make_interval(secs => ${ROTATION_GRACE_SECONDS})`,
      presented,
    );
    if (graced) return { ok: true, session: graced, refreshToken: next.token };

    // 3. Why it failed. An old token outside the grace window means someone else holds a copy: end the session.
    const known = await this.sessions
      .createQueryBuilder('s')
      .select(['s.id', 's.refreshTokenHash', 's.revokedAt'])
      .addSelect(`s."expiresAt" <= now() OR s."absoluteExpiresAt" <= now()`, 'expired')
      .where(`s."refreshTokenHash" = :presented OR s."previousTokenHash" = :presented`, { presented })
      .getRawAndEntities();
    const row = known.entities[0];
    if (!row) return { ok: false, reason: 'unknown' };
    if (row.revokedAt) return { ok: false, reason: 'revoked' };
    if (row.refreshTokenHash === presented) return { ok: false, reason: 'expired' };

    await this.revokeById(row.id, SessionRevokeReason.REUSE_DETECTED);
    return { ok: false, reason: 'reuse_detected' };
  }

  private async rotateWhere(newHash: string, match: string, presented: string): Promise<UserSession | null> {
    const result = await this.sessions
      .createQueryBuilder()
      .update(UserSession)
      .set({
        previousTokenHash: () => `"refreshTokenHash"`,
        refreshTokenHash: newHash,
        rotatedAt: () => 'now()',
        lastUsedAt: () => 'now()',
        expiresAt: () => `LEAST(now() + interval '${SESSION_SLIDING_DAYS} days', "absoluteExpiresAt")`,
      })
      .where(match, { presented })
      .andWhere(`"revokedAt" IS NULL AND "expiresAt" > now() AND "absoluteExpiresAt" > now()`)
      .returning('*')
      .execute();
    const raw = (result.raw as Record<string, unknown>[])[0];
    return raw ? this.sessions.create(raw as Partial<UserSession>) : null;
  }

  /** For the auth guard: is this session live? One primary-key lookup. */
  async isActive(userId: string, sessionId: string): Promise<boolean> {
    const live = await this.sessions
      .createQueryBuilder('s')
      .where('s.id = :sessionId AND s."userId" = :userId', { sessionId, userId })
      .andWhere(`s."revokedAt" IS NULL AND s."expiresAt" > now()`)
      .getExists();
    if (live) return true;
    // Access tokens issued before the deploy name a Redis session; they stop working when it is upgraded or expires.
    return !!(await this.getLegacy(userId, sessionId));
  }

  /** The user's live sessions, most recently used first (the device list). */
  listActive(userId: string): Promise<UserSession[]> {
    return this.sessions
      .createQueryBuilder('s')
      .where('s."userId" = :userId AND s."revokedAt" IS NULL AND s."expiresAt" > now()', { userId })
      .orderBy('s."lastUsedAt"', 'DESC')
      .getMany();
  }

  /** Revokes one of the user's own sessions. False if it is not theirs or already ended. */
  async revoke(userId: string, sessionId: string, reason: SessionRevokeReason): Promise<boolean> {
    const result = await this.sessions.update(
      { id: sessionId, userId, revokedAt: IsNull() },
      { revokedAt: () => 'now()', revokedReason: reason },
    );
    await this.deleteLegacy(userId, sessionId);
    return result.affected === 1;
  }

  async revokeAll(userId: string, reason: SessionRevokeReason): Promise<void> {
    await this.sessions.update({ userId, revokedAt: IsNull() }, { revokedAt: () => 'now()', revokedReason: reason });
    await this.cache.deleteByPattern(`session:${userId}:*`, LEGACY_SCAN_COUNT);
  }

  private async revokeById(id: string, reason: SessionRevokeReason): Promise<void> {
    await this.sessions.update({ id, revokedAt: IsNull() }, { revokedAt: () => 'now()', revokedReason: reason });
  }

  // ---- Legacy Redis sessions (pre-Phase-A), read and delete only ----

  getLegacy(userId: string, sessionId: string): Promise<ISession | null> {
    return this.cache.getCache<ISession>(`session:${userId}:${sessionId}`);
  }

  async deleteLegacy(userId: string, sessionId: string): Promise<void> {
    await this.cache.delCache(`session:${userId}:${sessionId}`);
  }
}
