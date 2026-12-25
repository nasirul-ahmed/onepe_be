import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Wallet } from './wallet.entity';

export enum LedgerEntryType {
  RESERVE = 'reserve',
  CONFIRM = 'confirm',
  RELEASE = 'release',
  CREDIT = 'credit',
  ADJUSTMENT = 'adjustment',
}

@Entity('wallet_ledger')
@Index(['walletId', 'createdAt'])
@Index(['referenceId'])
@Index(['walletId', 'idempotencyKey'], { unique: true })
@Index('IDX_wallet_ledger_created', ['createdAt']) // back office: ledger across all wallets by date
export class WalletLedger {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Wallet)
  @JoinColumn({ name: 'walletId' })
  wallet: Wallet;

  @Column('uuid')
  walletId: string;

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

  @Column({
    type: 'enum',
    enum: LedgerEntryType,
  })
  type: LedgerEntryType;

  @Column({
    type: 'bigint',
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseInt(value, 10),
    },
  })
  balanceAfter: number;

  @Column()
  referenceId: string;

  @Column({ nullable: true })
  idempotencyKey?: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata?: Record<string, any>;

  @Column({ nullable: true })
  notes?: string;

  @CreateDateColumn()
  createdAt: Date;
}
