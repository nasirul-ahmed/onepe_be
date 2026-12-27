import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum PlanType {
  PREPAID = 'prepaid',
  POSTPAID = 'postpaid',
  DONGLE = 'dongle',
}

@Entity('mobile_plans')
@Index(['operatorId', 'circleId']) // primary query pattern
@Index(['operatorId', 'circleId', 'planType'])
// Upsert key for plan sync. NULLs are distinct in Postgres, so seeded/manual plans (no provider id) never collide.
@Index('UQ_mobile_plans_operator_circle_provider_plan', ['operatorId', 'circleId', 'providerPlanId'], { unique: true })
export class MobilePlan {
  // Our id, referenced by recharge orders (InitiateRechargeDto.planId is a UUID). Never the provider's id.
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  operatorId: string;

  @Column()
  circleId: string;

  /** The plans provider's own plan id, set by plan sync. Null for seeded plans. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  providerPlanId: string | null;

  @Column({ nullable: true })
  planName: string;

  @Column({
    type: 'enum',
    enum: PlanType,
    default: PlanType.PREPAID,
  })
  planType: PlanType;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: number;

  @Column({ nullable: true })
  validity: string; // e.g., "28 days", "56 days"

  @Column({ nullable: true })
  validityInDays: number; // raw number like 30, 31, 28

  @Column({ nullable: true })
  data: string; // 28GB | 50GB

  @Column({ type: 'jsonb', nullable: true })
  benefits: Record<string, unknown>;

  @Column()
  description: string;

  @Column()
  planCategory: string;

  @Column({ default: false })
  isPopular: boolean;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown>;

  /** False once the plans provider stops listing it. Withdrawn plans are not shown and can't be bought. */
  @Column({ default: true })
  isActive: boolean;

  /** Set by staff to stop selling a plan (M11.9). Plan sync never clears it. */
  @Column({ type: 'timestamptz', nullable: true })
  hiddenAt: Date | null;

  @Column()
  syncedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
