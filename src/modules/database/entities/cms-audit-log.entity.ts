import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Who changed what from the CMS (Phase B). Insert-only: there is no update or delete route, and a trigger
 * (migration 1798200000000) rejects UPDATE and DELETE. `before`/`after` never contain secrets.
 *
 * `cmsUserId` has no foreign key on purpose: the record must outlive the account that wrote it.
 */
@Entity('cms_audit_log')
@Index('IDX_cms_audit_log_entity', ['entityType', 'entityId'])
@Index('IDX_cms_audit_log_created', ['createdAt'])
export class CmsAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  cmsUserId: string | null;

  /** Denormalised so the log stays readable if the account is renamed or removed. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  cmsUserEmail: string | null;

  /** e.g. `banner.create`, `cms_user.update`, `auth.login`. */
  @Column({ type: 'varchar', length: 64 })
  action: string;

  @Column({ type: 'varchar', length: 64 })
  entityType: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  entityId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  before: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  after: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @Column({ type: 'varchar', length: 256, nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
