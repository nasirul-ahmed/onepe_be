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
import { RewardTrigger } from './reward-campaign.entity';
import { PrizeKind, RewardPrize } from './reward-prize.entity';
import { User } from './user.entity';

/**
 * A user's scratch card. The prize is chosen and copied when the card is given, so later CMS edits never change what
 * someone has won. Cash reaches the wallet when the card is scratched.
 */
@Entity('scratch_cards')
@Unique('UQ_scratch_cards_user_trigger', ['userId', 'trigger'])
@Index('IDX_scratch_cards_user_created', ['userId', 'createdAt'])
@Check(
  'CHK_scratch_cards_amount',
  `("kind" = 'cash' AND "amountPaise" > 0) OR ("kind" = 'brand' AND "amountPaise" = 0)`,
)
export class ScratchCard {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_scratch_cards' })
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_scratch_cards_user' })
  user?: User;

  /** "First" happens once, so one card per user and trigger. */
  @Column({ type: 'varchar', length: 32 })
  trigger: RewardTrigger;

  /** The recharge or top-up that earned it. */
  @Column({ type: 'varchar', length: 64 })
  sourceId: string;

  @Column('uuid')
  prizeId: string;

  @ManyToOne(() => RewardPrize)
  @JoinColumn({ name: 'prizeId', foreignKeyConstraintName: 'FK_scratch_cards_prize' })
  prize?: RewardPrize;

  @Column({ type: 'varchar', length: 8 })
  kind: PrizeKind;

  @Column({ type: 'int', default: 0 })
  amountPaise: number;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  brandName: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  brandLogoUrl: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  terms: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  redeemUrl: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  couponCode: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  validUntil: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  scratchedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
