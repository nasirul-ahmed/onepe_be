import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

const paise = { to: (value: number) => value, from: (value: string) => Number(value) };

/**
 * M11.9: a recharge was refused because the plan's price was no longer the one the customer saw. One open row per plan
 * and current price, counting the refusals, so staff see what to check instead of one line per customer.
 */
@Entity('plan_price_alerts')
@Index('UQ_plan_price_alerts_open', ['planId', 'currentPaise'], { unique: true, where: '"reviewedAt" IS NULL' })
@Index('IDX_plan_price_alerts_last_seen', ['lastSeenAt'])
export class PlanPriceAlert {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_plan_price_alerts' })
  id: string;

  /** No foreign key: the alert must outlive the plan. */
  @Column('uuid')
  planId: string;

  @Column({ type: 'varchar', length: 64 })
  operatorId: string;

  @Column({ type: 'varchar', length: 64 })
  circleId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  planName: string | null;

  /** What the last refused customer saw. Sent by the app, so it is a hint for staff, never used for money. */
  @Column({ type: 'bigint', transformer: paise })
  shownPaise: number;

  @Column({ type: 'bigint', transformer: paise })
  currentPaise: number;

  @Column({ type: 'int', default: 1 })
  refusedCount: number;

  @Column('uuid')
  lastUserId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  firstSeenAt: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastSeenAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  reviewedByEmail: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  reviewNote: string | null;
}
