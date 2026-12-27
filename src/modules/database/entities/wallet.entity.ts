import { Transaction } from '@modules/database/entities/transaction.entity';
import { Currency, WalletStatus } from '@shared/enums/wallet.enum';
import { Exclude } from 'class-transformer';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

@Entity('wallets')
@Index(['userId'], { unique: true })
// The last line of defence for money (M12.4): Postgres refuses these states whatever the code does.
@Check('CHK_wallets_balance_not_negative', 'balance >= 0')
@Check('CHK_wallets_held_within_balance', '"heldBalance" >= 0 AND "heldBalance" <= balance')
export class Wallet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @OneToOne(() => User, (user) => user.wallet)
  @JoinColumn({ name: 'userId' })
  user: User;

  /**
   * TOTAL balance (paise)
   */
  @Column({
    type: 'bigint',
    default: 0,
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseInt(value, 10),
    },
  })
  balance: number;

  /**
   * HELD balance (paise)
   */
  @Column({
    type: 'bigint',
    default: 0,
    transformer: {
      to: (value: number) => value,
      from: (value: string) => parseInt(value, 10),
    },
  })
  heldBalance: number;

  get availableBalance(): number {
    return Number(this.balance) - Number(this.heldBalance);
  }

  @Column({
    type: 'enum',
    enum: WalletStatus,
    default: WalletStatus.ACTIVE,
  })
  status: WalletStatus;

  @Column({
    type: 'enum',
    enum: Currency,
    default: Currency.INR,
  })
  currency: Currency;

  @Column({ nullable: true })
  pin?: string;

  @Column({ default: false })
  pinSet: boolean;

  @OneToMany(() => Transaction, (transaction) => transaction.wallet)
  transactions: Transaction[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Exclude()
  @Column({ default: 0 })
  version: number;
}
