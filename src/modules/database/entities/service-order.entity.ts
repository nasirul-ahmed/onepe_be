import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

export enum ServiceType {
  MOBILE_RECHARGE = 'MOBILE_RECHARGE',
  DTH = 'DTH',
  FASTAG = 'FASTAG',
  WATER_BILL = 'WATER_BILL',
  GAS_BILL = 'GAS_BILL',
  ELECTRICITY = 'ELECTRICITY',
  BROADBAND = 'BROADBAND',
  CREDIT_CARD_BILL = 'CREDIT_CARD_BILL',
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
export class ServiceOrder {
  @PrimaryColumn()
  id: string; // SO_{uuid} — caller generates

  @Column()
  userId: string;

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

  // All service-specific fields live here
  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, any>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date;
}
