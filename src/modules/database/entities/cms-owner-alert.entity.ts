import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** System reminders, raised at most once per kind and day: every server's hourly job may try. */
export const ONCE_A_DAY_ALERTS = ['bank_check.overdue', 'reward_account.low', 'reward_account.mismatch'] as const;
export const ONCE_A_DAY_WHERE = `kind IN ('bank_check.overdue', 'reward_account.low', 'reward_account.mismatch')`;

/**
 * Back office BO3.1 (docs/plan-cms-back-office-lean.md, D4): what the owner must hear about: every manual money action
 * and its approval request, account actions, reviewed top-ups. Written in the same transaction as the action it
 * reports, so an alert exists exactly when the action committed. Shown to super admins in the admin app; email later.
 */
@Entity('cms_owner_alerts')
@Index('IDX_cms_owner_alerts_created', ['createdAt'])
@Index('IDX_cms_owner_alerts_unseen', ['createdAt'], { where: '"seenAt" IS NULL' })
@Index('UQ_cms_owner_alerts_once', ['kind', 'entityId'], { unique: true, where: ONCE_A_DAY_WHERE })
export class CmsOwnerAlert {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** e.g. `money_action.requested`, `money_action.executed`, `customer.suspend`, `topup.reviewed`. */
  @Column({ type: 'varchar', length: 48 })
  kind: string;

  @Column({ type: 'varchar', length: 16, default: 'info' })
  severity: 'info' | 'warning' | 'error';

  @Column({ type: 'varchar', length: 48 })
  entityType: string;

  @Column({ type: 'varchar', length: 128 })
  entityId: string;

  @Column({ type: 'varchar', length: 500 })
  summary: string;

  /** The CMS user whose action raised it; no foreign key, like the audit log. */
  @Column({ type: 'uuid', nullable: true })
  actorId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  actorEmail: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  seenAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  seenBy: string | null;
}
