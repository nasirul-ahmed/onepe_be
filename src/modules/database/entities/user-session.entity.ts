import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity';

export enum SessionPlatform {
  WEB = 'web',
  ANDROID = 'android',
  IOS = 'ios',
}

export enum SessionRevokeReason {
  LOGOUT = 'logout',
  LOGOUT_ALL = 'logout_all',
  REMOTE = 'remote', // signed out from another device's session list
  REUSE_DETECTED = 'reuse_detected',
  USER_BLOCKED = 'user_blocked',
  CMS_ADMIN = 'cms_admin', // signed out everywhere by staff from the CMS (back office BO1)
}

/**
 * One login on one device (Phase A, docs/design-rethink-sessions-cms-config.md). Postgres is the source of truth;
 * the access token's `sessionId` is this row's id, and the auth guard rejects a token whose row is revoked or expired.
 *
 * The refresh token itself is never stored, only its SHA-256 hash. Rotation replaces `refreshTokenHash` and keeps the
 * previous hash for a short grace window; the previous token presented after that window means it was copied, and the
 * whole session is revoked.
 */
@Entity('user_sessions')
@Index('IDX_user_sessions_user_active', ['userId'], { where: '"revokedAt" IS NULL' }) // matches 1798100000000
@Index('IDX_user_sessions_user', ['userId']) // rewards: every phone a user has ever signed in on
export class UserSession {
  /**
   * A uuid for new sessions. Not a uuid column: legacy Redis sessions (21-char nanoid ids) keep their id when
   * upgraded, so access tokens issued before the deploy stay valid.
   */
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_user_sessions_user' })
  user?: User;

  @Index('UQ_user_sessions_refresh_token_hash', { unique: true })
  @Column({ type: 'char', length: 64 })
  refreshTokenHash: string;

  @Index('IDX_user_sessions_previous_token_hash')
  @Column({ type: 'char', length: 64, nullable: true })
  previousTokenHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  rotatedAt: Date | null;

  /** Sent by native apps (generated on first launch, kept in secure storage); the browser fingerprint on web. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  deviceId: string | null;

  @Column({ type: 'varchar', length: 16 })
  platform: SessionPlatform;

  @Column({ type: 'varchar', length: 128, nullable: true })
  deviceName: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  appVersion: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  lastUsedAt: Date;

  /** Sliding: moved forward on every refresh, never past `absoluteExpiresAt`. */
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz' })
  absoluteExpiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  revokedReason: SessionRevokeReason | null;
}
