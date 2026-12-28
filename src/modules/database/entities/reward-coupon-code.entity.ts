import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { RewardPrize } from './reward-prize.entity';
import { ScratchCard } from './scratch-card.entity';

/** Codes a brand gave us, one per winner. A code belongs to at most one card, and a card has at most one. */
@Entity('reward_coupon_codes')
@Unique('UQ_reward_coupon_codes_prize_code', ['prizeId', 'code'])
@Unique('UQ_reward_coupon_codes_card', ['cardId'])
@Index('IDX_reward_coupon_codes_free', ['prizeId'], { where: '"cardId" IS NULL' })
export class RewardCouponCode {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_reward_coupon_codes' })
  id: string;

  @Column('uuid')
  prizeId: string;

  @ManyToOne(() => RewardPrize)
  @JoinColumn({ name: 'prizeId', foreignKeyConstraintName: 'FK_reward_coupon_codes_prize' })
  prize?: RewardPrize;

  @Column({ type: 'varchar', length: 64 })
  code: string;

  @Column({ type: 'uuid', nullable: true })
  cardId: string | null;

  @ManyToOne(() => ScratchCard)
  @JoinColumn({ name: 'cardId', foreignKeyConstraintName: 'FK_reward_coupon_codes_card' })
  card?: ScratchCard;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
