import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Wallet } from './wallet.entity';

/**
 * WalletLedger entity — immutable append-only ledger for financial auditability.
 *
 * This table implements double-entry bookkeeping principles:
 * - Every transaction is recorded as immutable entries
 * - Balance is derived from ledger (no direct updates to wallet.balance)
 * - Provides full audit trail for RBI/compliance
 *
 * Core fields only — business details (operator, circle, etc.) stored in metadata JSONB.
 */
export enum LedgerEntryType {
  /**
   * Funds reserved (moved from available to held)
   * Example: User initiates recharge, amount held pending provider response
   */
  RESERVE = 'reserve',

  /**
   * Reserved funds confirmed (deducted from held, final debit)
   * Example: Recharge successful, held amount becomes final debit
   */
  CONFIRM = 'confirm',

  /**
   * Reserved funds released (moved from held back to available)
   * Example: Recharge failed/timeout, hold released
   */
  RELEASE = 'release',

  /**
   * Direct credit (no hold involved)
   * Example: Refund, settlement, promotional credit
   */
  CREDIT = 'credit',

  /**
   * Adjustment (manual correction, reconciliation)
   * Example: Admin correction, provider settlement mismatch
   */
  ADJUSTMENT = 'adjustment',
}

@Entity('wallet_ledger')
@Index(['walletId', 'createdAt'])
@Index(['referenceId'])
@Index(['idempotencyKey'])
export class WalletLedger {
  /**
   * Primary key (UUID)
   */
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Foreign key to wallet
   */
  @ManyToOne(() => Wallet)
  @JoinColumn({ name: 'walletId' })
  wallet: Wallet;

  @Column('uuid')
  walletId: string;

  /**
   * Amount (decimal, precision: 15, scale: 2)
   * Always positive; direction determined by 'type' field
   */
  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount: number;

  /**
   * Ledger entry type (RESERVE, CONFIRM, RELEASE, CREDIT, ADJUSTMENT)
   * Determines how this entry affects wallet balance
   */
  @Column({
    type: 'enum',
    enum: LedgerEntryType,
  })
  type: LedgerEntryType;

  /**
   * Balance after this entry (for quick audit, not recomputed)
   * Derived from: previous_balance + this_entry
   */
  @Column({ type: 'decimal', precision: 15, scale: 2 })
  balanceAfter: number;

  /**
   * Reference ID (e.g., transaction ID, recharge ID)
   * Used to link ledger entries to business transactions
   */
  @Column()
  referenceId: string;

  /**
   * Idempotency key (prevent duplicate ledger entries)
   * Unique per wallet + operation
   */
  @Column({ nullable: true })
  idempotencyKey: string;

  /**
   * Business context as JSONB metadata
   * Examples:
   * {
   *   "service": "recharge",
   *   "mobile": "98xxxxxx",
   *   "operator": "JIO",
   *   "circle": "AP",
   *   "planId": "1234"
   * }
   * or:
   * {
   *   "service": "refund",
   *   "reason": "auto-refund-timeout",
   *   "originalTransactionId": "txn-123"
   * }
   */
  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  /**
   * Notes (for manual adjustments, reconciliation)
   */
  @Column({ nullable: true })
  notes: string;

  /**
   * Created timestamp (immutable)
   */
  @CreateDateColumn()
  createdAt: Date;
}
