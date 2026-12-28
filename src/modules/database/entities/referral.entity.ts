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

/** Who invited whom. Postgres allows one inviter per person and nobody can invite themselves. */
@Entity('referrals')
@Unique('UQ_referrals_invitee', ['inviteeId'])
@Index('IDX_referrals_inviter_created', ['inviterId', 'createdAt'])
@Check('CHK_referrals_not_self', `"inviterId" <> "inviteeId"`)
@Check('CHK_referrals_reward_not_negative', `"rewardPaise" >= 0`)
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

  /** What the inviter was paid; 0 when rewards were off, or a limit or the budget was reached. */
  @Column({ type: 'int', default: 0 })
  rewardPaise: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
