import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { RewardTrigger } from './reward-campaign.entity';
import { User } from './user.entity';

/**
 * Phones that already earned a reward: one phone earns each reward type once, whoever is signed in. Only ids sent by
 * the phone apps are kept; a browser's id is a guess that strangers can share.
 */
@Entity('reward_devices')
export class RewardDevice {
  @PrimaryColumn({ type: 'varchar', length: 128, primaryKeyConstraintName: 'PK_reward_devices' })
  deviceId: string;

  @PrimaryColumn({ type: 'varchar', length: 32, primaryKeyConstraintName: 'PK_reward_devices' })
  trigger: RewardTrigger;

  /** Who used the phone when it earned: the new user for an invite, the card's owner otherwise. */
  @Column('uuid')
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_reward_devices_user' })
  user?: User;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
