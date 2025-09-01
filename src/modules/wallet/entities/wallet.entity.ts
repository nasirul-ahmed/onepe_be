import { Currency, WalletStatus } from '@shared/enums/wallet.enum';
import { Exclude } from 'class-transformer';
import { Transaction } from 'src/modules/transactions/entities/transaction.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../modules/users/entities/user.entity';

/**
 * Wallet entity for Postgres. Represents a user's wallet for recharge/payments.
 *
 * - Uses UUID as primary key for scalability.
 * - Decimal(15,2) for balance to avoid floating point errors.
 * - Enums for status/currency for type safety.
 * - Optimistic locking via version field.
 */
@Entity('wallets')
export class Wallet {
  /**
   * Primary key (UUID)
   */
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * One-to-one relation to User
   */
  @OneToOne(() => User, (user) => user.wallet)
  @JoinColumn()
  user: User;

  /**
   * Wallet balance (decimal, precision: 15, scale: 2)
   */
  @Column({ type: 'decimal', precision: 15, scale: 2, default: 0 })
  balance: number;

  /**
   * Wallet status (enum)
   */
  @Column({
    type: 'enum',
    enum: WalletStatus,
    default: WalletStatus.ACTIVE,
  })
  status: WalletStatus;

  /**
   * Wallet currency (enum)
   */
  @Column({
    type: 'enum',
    enum: Currency,
    default: Currency.INR,
  })
  currency: Currency;

  /**
   * Hashed PIN for wallet security (nullable)
   */
  @Column({ nullable: true })
  pin: string;

  /**
   * Whether PIN is set
   */
  @Column({ default: false })
  pinSet: boolean;

  /**
   * One-to-many relation to transactions
   */
  @OneToMany(() => Transaction, (transaction) => transaction.wallet)
  transactions: Transaction[];

  /**
   * Created timestamp
   */
  @CreateDateColumn()
  createdAt: Date;

  /**
   * Updated timestamp
   */
  @UpdateDateColumn()
  updatedAt: Date;

  /**
   * Optimistic locking version field
   */
  @Exclude()
  @Column({ default: 0 })
  version: number;
}
