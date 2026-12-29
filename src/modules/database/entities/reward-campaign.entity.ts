import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export enum RewardTrigger {
  /** A friend joined with the user's code and made a first payment: money straight to the wallet. */
  INVITE = 'INVITE',
  /** First successful recharge: a scratch card. */
  FIRST_RECHARGE = 'FIRST_RECHARGE',
  /** First successful top-up: a scratch card. */
  FIRST_TOPUP = 'FIRST_TOPUP',
}

/**
 * One row per trigger. Its row lock is taken first by everything that gives rewards, so limits and the budget hold
 * however many requests arrive at once; the CHECK is the last line of defence.
 */
@Entity('reward_campaigns')
@Check('CHK_reward_campaigns_budget', `"spentPaise" >= 0 AND "spentPaise" <= "budgetPaise"`)
@Check('CHK_reward_campaigns_amounts', `"amountPaise" >= 0 AND "minAmountPaise" >= 0 AND "monthlyLimitPerUser" >= 0`)
export class RewardCampaign {
  @PrimaryColumn({ type: 'varchar', length: 32, primaryKeyConstraintName: 'PK_reward_campaigns' })
  trigger: RewardTrigger;

  @Column({ type: 'boolean', default: false })
  isActive: boolean;

  /** INVITE only: what the inviter gets per friend. */
  @Column({ type: 'int', default: 0 })
  amountPaise: number;

  /** The smallest payment that counts. */
  @Column({ type: 'int', default: 0 })
  minAmountPaise: number;

  /** INVITE only: paid invites per inviter, by the India month of the friend's payment. */
  @Column({ type: 'int', default: 0 })
  monthlyLimitPerUser: number;

  /** Total wallet money this campaign may ever give. */
  @Column({ type: 'int', default: 0 })
  budgetPaise: number;

  /** Given or promised on a card that isn't scratched yet. */
  @Column({ type: 'int', default: 0 })
  spentPaise: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
