import { Check, Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * The company money that pays for rewards. There is exactly one row. It is changed only by RewardAccountService, and
 * every change of the balance has a row in `reward_account_entries`. All amounts are paise.
 */
@Entity('reward_account')
@Check('CHK_reward_account_single', `"id" = 1`)
@Check('CHK_reward_account_amounts', `"reservedPaise" >= 0 AND "reservedPaise" <= "balancePaise"`)
@Check('CHK_reward_account_low_balance', `"lowBalancePaise" >= 0`)
@Check('CHK_reward_account_yearly_limit', `"yearlyLimitPaise" >= 0`)
export class RewardAccount {
  @PrimaryColumn({ type: 'smallint', default: 1, primaryKeyConstraintName: 'PK_reward_account' })
  id: number;

  @Column({ type: 'bigint', default: 0 })
  balancePaise: string;

  /** Part of the balance: cash on scratch cards that were given but not opened yet. */
  @Column({ type: 'bigint', default: 0 })
  reservedPaise: string;

  /** The owner is told when less than this is free. */
  @Column({ type: 'bigint', default: 50000 })
  lowBalancePaise: string;

  /** The most one user can get per financial year (from 1 April, India time), unopened cards included. */
  @Column({ type: 'bigint', default: 200000 })
  yearlyLimitPaise: string;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
