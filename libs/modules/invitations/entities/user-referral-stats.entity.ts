import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('user_referral_stats')
export class UserReferralStats {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @OneToOne('User', 'referralStats')
  @JoinColumn({ name: 'userId' })
  user: any;

  @Column({ default: 0 })
  totalInvitesSent: number;

  @Column({ default: 0 })
  totalInvitesAccepted: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  totalEarnings: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  pendingEarnings: number;

  @Column({ default: 0 })
  successfulReferrals: number;

  @Column({ type: 'json', nullable: true })
  monthlyStats: Array<{
    month: string;
    invitesSent: number;
    invitesAccepted: number;
    earnings: number;
  }>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
