import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { CMSUser } from './cms-user.entity';

export enum CmsSessionRevokeReason {
  LOGOUT = 'logout',
  REUSE_DETECTED = 'reuse_detected',
  USER_CHANGED = 'user_changed', // role/status change or TOTP reset by a super admin
}

/**
 * One CMS login (Phase B). Same model as `user_sessions` (Phase A), with short lifetimes: the session ends after
 * 8 h without a refresh, and 24 h after login whatever happens. Only the refresh token's SHA-256 hash is stored.
 */
@Entity('cms_sessions')
@Index('IDX_cms_sessions_user_active', ['cmsUserId'], { where: '"revokedAt" IS NULL' })
export class CmsSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  cmsUserId: string;

  @ManyToOne(() => CMSUser, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'cmsUserId', foreignKeyConstraintName: 'FK_cms_sessions_cms_user' })
  cmsUser?: CMSUser;

  @Index('UQ_cms_sessions_refresh_token_hash', { unique: true })
  @Column({ type: 'char', length: 64 })
  refreshTokenHash: string;

  @Index('IDX_cms_sessions_previous_token_hash')
  @Column({ type: 'char', length: 64, nullable: true })
  previousTokenHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  rotatedAt: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @Column({ type: 'varchar', length: 256, nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  lastUsedAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz' })
  absoluteExpiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  revokedReason: CmsSessionRevokeReason | null;
}
