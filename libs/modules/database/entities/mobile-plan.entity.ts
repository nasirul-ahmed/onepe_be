import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum PlanType {
  PREPAID = 'prepaid',
  POSTPAID = 'postpaid',
  DONGLE = 'dongle',
}

@Entity('mobile_plans')
@Index(['operatorId', 'circleId']) // primary query pattern
@Index(['operatorId', 'circleId', 'planType'])
export class MobilePlan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  operatorId: string;

  @Column()
  circleId: string;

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

  @Column()
  syncedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
