import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity';

export enum ServiceType {
  MOBILE_RECHARGE = 'MOBILE_RECHARGE',
  DTH = 'DTH',
  FASTAG = 'FASTAG',
  WATER_BILL = 'WATER_BILL',
  GAS_BILL = 'GAS_BILL',
  ELECTRICITY = 'ELECTRICITY',
  BROADBAND = 'BROADBAND',
  CREDIT_CARD_BILL = 'CREDIT_CARD_BILL',
  INSURANCE = 'INSURANCE',
  EDUCATION = 'EDUCATION',
  /** Any other biller category added in the CMS. */
  BILL_PAYMENT = 'BILL_PAYMENT',
}

export enum ServiceOrderStatus {
  INITIATED = 'INITIATED',
  PROCESSING = 'PROCESSING',
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
}

// Valid transitions — enforced in processor, not DB
export const ORDER_TRANSITIONS: Record<ServiceOrderStatus, ServiceOrderStatus[]> = {
  [ServiceOrderStatus.INITIATED]: [ServiceOrderStatus.PROCESSING, ServiceOrderStatus.FAILED],
  [ServiceOrderStatus.PROCESSING]: [ServiceOrderStatus.PENDING, ServiceOrderStatus.SUCCESS, ServiceOrderStatus.FAILED],
  [ServiceOrderStatus.PENDING]: [ServiceOrderStatus.SUCCESS, ServiceOrderStatus.FAILED],
  [ServiceOrderStatus.SUCCESS]: [],
  [ServiceOrderStatus.FAILED]: [],
};

@Entity('service_orders')
@Index(['userId', 'createdAt'])
@Index(['userId', 'serviceType'])
@Index(['serviceType', 'status'])
@Index(['providerReferenceId'])
@Index(['transactionId'])
@Index('IDX_service_orders_created', ['createdAt']) // back office: all orders by date
@Index('IDX_service_orders_status_created', ['status', 'createdAt']) // back office: pending queue, status filters
@Index('IDX_service_orders_status_next_retry', ['status', 'nextRetryAt']) // status poller
// M11.2: the same request sent twice can only ever create one order.
@Index('UQ_service_orders_user_client_request', ['userId', 'clientRequestId'], {
  unique: true,
  where: '"clientRequestId" IS NOT NULL',
})
// One bill quote pays for one order.
@Index('UQ_service_orders_bill_quote', ['billQuoteId'], { unique: true, where: '"billQuoteId" IS NOT NULL' })
export class ServiceOrder {
  @PrimaryColumn()
  id: string; // SO_{uuid} — caller generates

  @Column('uuid')
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_service_orders_user' })
  user?: User;

  /** The app's Idempotency-Key for this recharge attempt. Null on orders from before M11.2. */
  @Column({ type: 'uuid', nullable: true })
  clientRequestId: string | null;

  /** Bill payments only: the bill the user agreed to pay. */
  @Column({ type: 'uuid', nullable: true })
  billQuoteId: string | null;

  @Column()
  transactionId: string; // wallet Transaction.reference

  @Column({ type: 'enum', enum: ServiceType })
  serviceType: ServiceType;

  @Column({
    type: 'enum',
    enum: ServiceOrderStatus,
    default: ServiceOrderStatus.INITIATED,
  })
  status: ServiceOrderStatus;

  // One canonical identifier for the service target
  @Column()
  targetIdentifier: string;
  // MOBILE_RECHARGE → mobile number
  // DTH             → subscriber ID
  // FASTAG          → vehicle number
  // WATER/GAS/ELEC  → consumer/CA/BP number

  @Column('decimal', { precision: 10, scale: 2 })
  amount: number;

  // Provider tracking
  @Column({ nullable: true })
  providerId: string;

  @Column({ nullable: true })
  providerReferenceId: string;

  @Column({ type: 'jsonb', nullable: true })
  providerRaw: Record<string, any>; // immutable snapshot, never overwrite

  // Failure + retry
  @Column({ nullable: true })
  failureReason: string;

  @Column({ default: 0 })
  retryCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  nextRetryAt: Date;

  /** Set when the system has given up on finding the outcome: the money stays held until a person settles it. */
  @Column({ type: 'timestamptz', nullable: true })
  needsReviewAt: Date | null;

  // All service-specific fields live here
  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, any>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date;
}
