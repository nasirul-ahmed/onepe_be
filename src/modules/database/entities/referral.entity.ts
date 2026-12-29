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
import { User } from './user.entity';

/**
 * waiting:  the friend joined and has until `expiresAt` to make the first payment
 * earned:   payment made; paid as soon as the account, budget and campaign allow it
 * paid:     the money is in the inviter's wallet
 * not_paid: a limit was reached or a rule broken; see `closedReason`
 * expired:  no payment in time
 * refused:  stopped by staff
 */
export type ReferralStatus = 'waiting' | 'earned' | 'paid' | 'not_paid' | 'expired' | 'refused';

export type NotPaidReason =
  | 'monthly_limit'
  | 'yearly_limit'
  | 'phone_used'
  | 'account_blocked'
  /** Invites were switched off when the friend joined. */
  | 'rewards_off'
  /** Used before invites had a status, and never paid. */
  | 'earlier_rules';

/** Who invited whom. Postgres allows one inviter per person and nobody can invite themselves. */
@Entity('referrals')
@Unique('UQ_referrals_invitee', ['inviteeId'])
@Index('IDX_referrals_inviter_created', ['inviterId', 'createdAt'])
@Index('IDX_referrals_open', ['status', 'earnedAt'], { where: `"status" IN ('waiting', 'earned')` })
@Check('CHK_referrals_not_self', `"inviterId" <> "inviteeId"`)
@Check('CHK_referrals_reward_not_negative', `"rewardPaise" >= 0`)
@Check('CHK_referrals_status', `"status" IN ('waiting', 'earned', 'paid', 'not_paid', 'expired', 'refused')`)
@Check('CHK_referrals_paid', `("status" = 'paid') = ("rewardPaise" > 0)`)
export class Referral {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_referrals' })
  id: string;

  @Column('uuid')
  inviterId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'inviterId', foreignKeyConstraintName: 'FK_referrals_inviter' })
  inviter?: User;

  @Column('uuid')
  inviteeId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'inviteeId', foreignKeyConstraintName: 'FK_referrals_invitee' })
  invitee?: User;

  @Column({ type: 'varchar', length: 12 })
  code: string;

  @Column({ type: 'varchar', length: 12, default: 'waiting' })
  status: ReferralStatus;

  /** What the inviter gets, fixed when the friend joins, so later CMS changes don't break the promise. */
  @Column({ type: 'int', default: 0 })
  offeredPaise: number;

  /** The smallest payment that counts, fixed at the same moment. */
  @Column({ type: 'int', default: 0 })
  minPaymentPaise: number;

  /** The friend's payment must be made before this. */
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  earnedAt: Date | null;

  /** The payment that earned it. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  sourceId: string | null;

  /** What the inviter was paid: 0 unless `status` is paid. */
  @Column({ type: 'int', default: 0 })
  rewardPaise: number;

  /** When it was paid or ended. */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  closedReason: NotPaidReason | null;

  /** Why staff refused it. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
