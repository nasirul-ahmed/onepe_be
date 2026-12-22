import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Exclude } from 'class-transformer';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

/**
 * The dedupe authority for gateway webhooks. Redis can only ever be a fast path in front of this table.
 *
 * A row is inserted before the payment is processed and stamped with `processedAt` once the wallet
 * transaction commits. A redelivery whose row has `processedAt IS NULL` is therefore allowed through
 * again: the alternative — treating "seen" as "done" — silently drops a credit if the process dies
 * between the insert and the commit.
 */
@Entity('payment_webhook_events')
@Unique('UQ_payment_webhook_events_gateway_event', ['gateway', 'eventId'])
@Index('IDX_payment_webhook_events_order', ['gatewayOrderId']) // name matches migration 1766000000000
export class PaymentWebhookEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32 })
  gateway: PaymentGateway;

  /** Provider event id where one is sent, otherwise a deterministic key derived from the payload. */
  @Column({ type: 'varchar', length: 255 })
  eventId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  gatewayOrderId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  gatewayPaymentId: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  status: PaymentStatus;

  @Exclude()
  @Column({ type: 'timestamptz', nullable: true })
  processedAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  receivedAt: Date;
}
