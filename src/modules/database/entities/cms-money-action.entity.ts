import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Kinds staff can ask for today. Wallet credit/debit waits for owner decision D3 (BO3.6). */
export const RECHARGE_ACTION_KINDS = ['recharge_force_success', 'recharge_force_failed'] as const;
export const REWARD_ACCOUNT_ACTION_KINDS = ['reward_account_fund', 'reward_account_withdraw'] as const;
export const MONEY_ACTION_KINDS = [...RECHARGE_ACTION_KINDS, ...REWARD_ACCOUNT_ACTION_KINDS] as const;
export type RechargeActionKind = (typeof RECHARGE_ACTION_KINDS)[number];
export type RewardAccountActionKind = (typeof REWARD_ACCOUNT_ACTION_KINDS)[number];
export type MoneyActionKind = (typeof MONEY_ACTION_KINDS)[number];

export type MoneyActionStatus = 'pending_approval' | 'executed' | 'rejected' | 'cancelled' | 'expired' | 'failed';

/**
 * Back office BO3.2 (docs/plan-cms-back-office-lean.md, D1): a manual money action asked for by one CMS user (maker)
 * and carried out only when a different one (checker) approves. Every kind needs approval; no amount is exempt.
 *
 * - `(makerId, requestKey)` is unique: a double-clicked or retried request creates one row.
 * - At most one open request per target (partial unique index), so two people can't queue opposite settlements.
 * - Approval is one conditional UPDATE (`pending_approval`, not expired, checker ≠ maker), and the action runs in the
 *   same transaction, so it executes at most once. A refused execution rolls back and is then recorded as `failed`.
 *
 * `kind` and `status` are varchar, not enums, so a new kind needs no schema change. Rows are never deleted.
 */
@Entity('cms_money_actions')
@Index('UQ_cms_money_actions_request', ['makerId', 'requestKey'], { unique: true })
@Index('UQ_cms_money_actions_open_target', ['targetType', 'targetId'], {
  unique: true,
  where: `status = 'pending_approval'`,
})
@Index('IDX_cms_money_actions_status_created', ['status', 'createdAt'])
export class CmsMoneyAction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32 })
  kind: MoneyActionKind;

  /** `service_order`, or `reward_account` (always the target id `main`: there is one). */
  @Column({ type: 'varchar', length: 32 })
  targetType: string;

  @Column({ type: 'varchar', length: 128 })
  targetId: string;

  /** The money involved, in paise (a recharge's rupees converted), for display and alerts. */
  @Column({ type: 'bigint' })
  amountPaise: string;

  /** Why, with the evidence (provider portal status, ticket). */
  @Column({ type: 'varchar', length: 1000 })
  reason: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ticketRef: string | null;

  /** Kind-specific input: `{ providerReferenceId }` for a forced success, `{ bankReference }` for the rewards account. */
  @Column({ type: 'jsonb', default: () => `'{}'` })
  payload: Record<string, unknown>;

  @Column({ type: 'varchar', length: 64 })
  requestKey: string;

  @Column({ type: 'uuid' })
  makerId: string;

  @Column({ type: 'varchar', length: 255 })
  makerEmail: string;

  @Column({ type: 'uuid', nullable: true })
  checkerId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  checkerEmail: string | null;

  @Column({ type: 'varchar', length: 24, default: 'pending_approval' })
  status: MoneyActionStatus;

  /** The checker's note on approve or reject, or why it failed. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote: string | null;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  /** What execution did (order status before/after, whether the hold moved), or the refusal. */
  @Column({ type: 'jsonb', nullable: true })
  result: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
