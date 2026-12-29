import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Transaction } from './transaction.entity';
import { User } from './user.entity';

/** Rewards paid to a user. */
export const PAYOUT_KINDS = ['scratch_card', 'invite'] as const;
export type PayoutKind = (typeof PAYOUT_KINDS)[number];

/** `opening` covers the rewards that were given before the account existed; written once, by the migration. */
export type RewardEntryKind = 'opening' | 'funding' | 'withdrawal' | PayoutKind;

/**
 * Every movement of the rewards account, oldest first by id. A reward has one row here and one wallet transaction for
 * the same amount. Rows are never changed or deleted: a database trigger refuses it.
 */
@Entity('reward_account_entries')
@Unique('UQ_reward_account_entries_source', ['kind', 'sourceId'])
@Unique('UQ_reward_account_entries_transaction', ['transactionId'])
// One bank transfer can be added once.
@Index('UQ_reward_account_entries_funding_reference', ['bankReference'], {
  unique: true,
  where: `"kind" = 'funding'`,
})
@Index('IDX_reward_account_entries_user', ['userId', 'createdAt'])
@Index('IDX_reward_account_entries_created', ['createdAt'])
@Check(
  'CHK_reward_account_entries_sign',
  `("kind" IN ('opening', 'funding') AND "amountPaise" > 0) OR ("kind" IN ('withdrawal', 'scratch_card', 'invite') AND "amountPaise" < 0)`,
)
@Check('CHK_reward_account_entries_balance', `"balanceAfterPaise" >= 0`)
@Check(
  'CHK_reward_account_entries_payout',
  `("kind" IN ('scratch_card', 'invite')) = ("userId" IS NOT NULL AND "transactionId" IS NOT NULL)`,
)
@Check('CHK_reward_account_entries_funding', `"kind" <> 'funding' OR "bankReference" IS NOT NULL`)
export class RewardAccountEntry {
  @PrimaryGeneratedColumn('increment', {
    type: 'bigint',
    primaryKeyConstraintName: 'PK_reward_account_entries',
  })
  id: string;

  @Column({ type: 'varchar', length: 16 })
  kind: RewardEntryKind;

  /** Paise: positive into the account, negative out of it. */
  @Column({ type: 'bigint' })
  amountPaise: string;

  @Column({ type: 'bigint' })
  balanceAfterPaise: string;

  /** The scratch card, invite or approved money action behind it. */
  @Column({ type: 'varchar', length: 64 })
  sourceId: string;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_reward_account_entries_user' })
  user?: User;

  /** The user's side of the same movement. */
  @Column({ type: 'uuid', nullable: true })
  transactionId: string | null;

  @ManyToOne(() => Transaction)
  @JoinColumn({ name: 'transactionId', foreignKeyConstraintName: 'FK_reward_account_entries_transaction' })
  transaction?: Transaction;

  @Column({ type: 'varchar', length: 64, nullable: true })
  bankReference: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
