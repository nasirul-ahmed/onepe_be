// src/modules/invitations/entities/invitation.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

// Type-only import to avoid circular dependency
type User = import('../../users/entities/user.entity').User;

export enum InvitationStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  EXPIRED = 'expired',
  REVOKED = 'revoked',
}

@Entity('invitations')
@Index(['referralCode'])
@Index(['invitedEmail'])
@Index(['invitedPhone'])
@Index(['inviterId', 'status'])
export class Invitation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  referralCode: string;

  @Column({ nullable: true })
  invitedEmail: string;

  @Column({ nullable: true })
  invitedPhone: string;

  @Column({
    type: 'enum',
    enum: InvitationStatus,
    default: InvitationStatus.PENDING,
  })
  status: InvitationStatus;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  inviterRewardAmount: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  inviteeRewardAmount: number;

  @Column({ nullable: true })
  inviterRewardTransactionId: string;

  @Column({ nullable: true })
  inviteeRewardTransactionId: string;

  @Column()
  expiresAt: Date;

  @Column({ nullable: true })
  acceptedAt: Date;

  @Column()
  inviterId: string;

  @Column({ nullable: true })
  invitedUserId: string;

  @ManyToOne('User', 'sentInvitations')
  @JoinColumn({ name: 'inviterId' })
  inviter: User;

  @ManyToOne('User', 'receivedInvitations', { nullable: true })
  @JoinColumn({ name: 'invitedUserId' })
  invitedUser: User;

  @Column({ type: 'json', nullable: true })
  metadata: any;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  isExpired(): boolean {
    return new Date() > this.expiresAt;
  }

  canBeAccepted(): boolean {
    return this.status === InvitationStatus.PENDING && !this.isExpired();
  }
}
