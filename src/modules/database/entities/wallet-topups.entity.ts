import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Exclude } from 'class-transformer';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export interface CheckoutSession {
  key?: string;
  paymentSessionId?: string;
}

@Entity('wallet_topups')
@Index('UQ_wallet_topups_gateway_order_id', ['gatewayOrderId'], { unique: true })
// Back office (BO1): date-ordered lists, per-customer history, status filters and lookup by gateway payment id.
@Index('IDX_wallet_topups_created', ['createdAt'])
@Index('IDX_wallet_topups_review_open', ['createdAt'], { where: '"reviewReason" IS NOT NULL AND "reviewedAt" IS NULL' }) // BO3.5 queue
@Index('IDX_wallet_topups_user_created', ['userId', 'createdAt'])
@Index('IDX_wallet_topups_status_created', ['status', 'createdAt'])
@Index('IDX_wallet_topups_gateway_payment_id', ['gatewayPaymentId'])
// M11.2: the same request sent twice can only ever create one top-up.
@Index('UQ_wallet_topups_user_client_request', ['userId', 'clientRequestId'], {
  unique: true,
  where: '"clientRequestId" IS NOT NULL',
})
export class WalletTopups {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  referenceId: string;

  @Column({ type: 'uuid', nullable: true })
  transactionId: string;

  @Column({ type: 'uuid' })
  userId: string;

  /** The app's Idempotency-Key for this attempt. Null on top-ups from before M11.2. */
  @Column({ type: 'uuid', nullable: true })
  clientRequestId: string | null;

  /** What the checkout needs (public ids only), so a repeated request opens the same gateway order. */
  @Exclude()
  @Column({ type: 'jsonb', nullable: true })
  checkoutSession: CheckoutSession | null;

  @Column({
    type: 'bigint',
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseInt(value, 10),
    },
  })
  amount: number;

  @Column({ type: 'varchar', length: 3, default: 'INR' })
  currency: string;

  @Column({ type: 'enum', enum: PaymentGateway })
  gateway: PaymentGateway;

  @Column({ type: 'varchar', length: 255, nullable: true })
  gatewayOrderId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  gatewayPaymentId: string;

  /** Why this top-up needs a person (amount mismatch, refund after credit, order creation failed). Null if fine. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  reviewReason: string | null;

  /** BO3.5: when a CMS user marked the flag as looked at, who, and their note. Fixing money is a separate action. */
  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  reviewNote: string | null;

  @Column({ type: 'enum', enum: PaymentStatus, default: PaymentStatus.PENDING })
  status: PaymentStatus;

  @Exclude()
  @Column({ type: 'jsonb', nullable: true })
  gatewayResponse: any;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  receipt: string;

  @Exclude()
  @Column({ type: 'varchar', length: 500, nullable: true })
  callbackUrl: string;

  @Exclude()
  @Column({ type: 'varchar', length: 500, nullable: true })
  webhookUrl: string;

  /** How often the reconcile job has asked the gateway about this pending top-up (M12.1), and when it asks next. */
  @Exclude()
  @Column({ type: 'int', default: 0 })
  retryCount: number;

  @Exclude()
  @Column({ type: 'timestamp', nullable: true })
  nextRetryAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
