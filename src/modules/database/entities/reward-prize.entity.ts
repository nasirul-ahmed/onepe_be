import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { RewardCampaign, RewardTrigger } from './reward-campaign.entity';

/** cash: money to the wallet. brand: a voucher, coupon or offer from a brand. */
export type PrizeKind = 'cash' | 'brand';

/**
 * What a scratch card contains. Only one prize per reward type can be on, so everyone gets the same: prizes by chance
 * may count as a lottery (docs/plan-company-rewards-account.md).
 */
@Entity('reward_prizes')
@Index('IDX_reward_prizes_trigger', ['trigger'])
@Index('UQ_reward_prizes_one_active', ['trigger'], { unique: true, where: '"isActive"' })
@Check(
  'CHK_reward_prizes_values',
  `"weight" > 0 AND "issuedCount" >= 0 AND ("maxCards" IS NULL OR "issuedCount" <= "maxCards") AND (("kind" = 'cash' AND "amountPaise" > 0) OR ("kind" = 'brand' AND "amountPaise" = 0))`,
)
export class RewardPrize {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_reward_prizes' })
  id: string;

  @Column({ type: 'varchar', length: 32 })
  trigger: RewardTrigger;

  @ManyToOne(() => RewardCampaign)
  @JoinColumn({ name: 'trigger', foreignKeyConstraintName: 'FK_reward_prizes_campaign' })
  campaign?: RewardCampaign;

  @Column({ type: 'varchar', length: 8 })
  kind: PrizeKind;

  @Column({ type: 'int', default: 0 })
  amountPaise: number;

  /** For example "₹100 off on your first order". */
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

  /** One code for everyone. Leave empty for an offer without a code, or when `usesUniqueCodes` is on. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  sharedCode: string | null;

  /** Every winner gets their own code from `reward_coupon_codes`; without a free code the prize isn't given. */
  @Column({ type: 'boolean', default: false })
  usesUniqueCodes: boolean;

  /** Not used while only one prize can be on. Kept for prizes by chance, if a lawyer allows them. */
  @Column({ type: 'int', default: 1 })
  weight: number;

  /** Null means no limit. */
  @Column({ type: 'int', nullable: true })
  maxCards: number | null;

  @Column({ type: 'int', default: 0 })
  issuedCount: number;

  /** Last moment the coupon can be used; not given after that. */
  @Column({ type: 'timestamptz', nullable: true })
  validUntil: Date | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
