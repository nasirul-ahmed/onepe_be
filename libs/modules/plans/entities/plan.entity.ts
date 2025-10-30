import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Circle } from './circle.entity';
import { Operator } from './operator.entity';

export enum PlanType {
  PREPAID = 'prepaid',
  POSTPAID = 'postpaid',
  DONGLE = 'dongle',
}

export enum PlanCategory {
  POPULAR = 'popular',
  DATA = 'data',
  TOPUP = 'topup',
  SPECIAL = 'special',
  FULL_TALKTIME = 'full_talktime',
  SMS = 'sms',
  ROAMING = 'roaming',
}

@Entity('plans')
@Index(['operator', 'circle', 'amount'])
@Index(['operator', 'circle', 'validity'])
@Index(['isActive', 'category'])
export class Plan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Operator, (operator) => operator.plans)
  operator: Operator;

  @ManyToOne(() => Circle, (circle) => circle.plans)
  circle: Circle;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: number;

  @Column()
  description: string;

  @Column({ nullable: true })
  validity: string; // e.g., "28 days", "56 days"

  @Column({ type: 'json', nullable: true })
  benefits: {
    data?: string; // "2GB/day"
    talktime?: string; // "Unlimited"
    sms?: string; // "100 SMS/day"
    validity?: string; // "28 days"
  };

  @Column({
    type: 'enum',
    enum: PlanType,
    default: PlanType.PREPAID,
  })
  type: PlanType;

  @Column({
    type: 'enum',
    enum: PlanCategory,
    default: PlanCategory.TOPUP,
  })
  category: PlanCategory;

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  popularity: number; // For sorting popular plans

  @Column({ type: 'json', nullable: true })
  metadata: any; // For additional plan data

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ nullable: true })
  createdBy: string;

  @Column({ nullable: true })
  updatedBy: string;
}
