import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Exclude } from 'class-transformer';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('wallet_topups')
export class WalletTopups {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  referenceId: string;

  @Column({ type: 'uuid', nullable: true })
  transactionId: string;

  @Column({ type: 'uuid' })
  userId: string;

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
