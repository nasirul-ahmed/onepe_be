import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Biller, BillerAmountMode } from './biller.entity';
import { User } from './user.entity';

export interface BillDetail {
  label: string;
  value: string;
}

/**
 * The bill a user was shown. A payment names a quote, so the amount is the one stored here and never the app's word.
 * One quote pays for at most one order (`UQ_service_orders_bill_quote`). Amounts are rupees, like `service_orders`.
 */
@Entity('bill_quotes')
@Index('IDX_bill_quotes_user_created', ['userId', 'createdAt'])
export class BillQuote {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_bill_quotes' })
  id: string;

  @Column('uuid')
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_bill_quotes_user' })
  user?: User;

  @Column('uuid')
  billerId: string;

  @ManyToOne(() => Biller)
  @JoinColumn({ name: 'billerId', foreignKeyConstraintName: 'FK_bill_quotes_biller' })
  biller?: Biller;

  /** `app_services.slug` the user came from. */
  @Column({ type: 'varchar', length: 64 })
  serviceSlug: string;

  @Column({ type: 'varchar', length: 64 })
  customerNumber: string;

  @Column({ type: 'jsonb' })
  inputs: Record<string, string>;

  @Column({ type: 'varchar', length: 128, nullable: true })
  customerName: string | null;

  /** The provider's id for this bill. The same number is never paid twice by one user. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  billNumber: string | null;

  @Column({ type: 'date', nullable: true })
  dueDate: string | null;

  @Column({ type: 'varchar', length: 8 })
  amountMode: BillerAmountMode;

  /** exact: what must be paid. range: the suggested amount, if there is one. */
  @Column('decimal', { precision: 10, scale: 2, nullable: true })
  amount: string | null;

  @Column('decimal', { precision: 10, scale: 2 })
  minAmount: string;

  @Column('decimal', { precision: 10, scale: 2 })
  maxAmount: string;

  /** Extra lines to show, for example "Minimum due". */
  @Column({ type: 'jsonb', default: [] })
  details: BillDetail[];

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
