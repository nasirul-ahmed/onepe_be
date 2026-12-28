import { Wallet } from '@modules/database/entities/wallet.entity';
import { AuthMethod, UserRole, UserStatus } from '@shared/enums/user-enums';
import * as bcrypt from 'bcrypt';
import { Exclude } from 'class-transformer';
import {
  BeforeInsert,
  BeforeUpdate,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Notification } from './notification.entity';
import { Transaction } from './transaction.entity';
import { UserDevice } from './user-devices.entity';

@Entity('users')
@Index('IDX_users_created', ['createdAt']) // back office: newest customers first
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: true })
  firstName: string;

  @Column({ nullable: true })
  lastName: string;

  @Index({ unique: true, where: '"email" IS NOT NULL' })
  @Column({ nullable: true })
  email: string;

  @Index({ unique: true, where: '"phone" IS NOT NULL' })
  @Column({ nullable: true })
  phone: string;

  @Exclude()
  @Column({ nullable: true })
  password: string;

  @Column({
    type: 'enum',
    enum: UserRole,
    default: UserRole.USER,
  })
  role: UserRole;

  @Column({
    type: 'enum',
    enum: UserStatus,
    default: UserStatus.PENDING_VERIFICATION,
  })
  status: UserStatus;

  @Column({
    type: 'enum',
    enum: AuthMethod,
    default: AuthMethod.MOBILE,
  })
  authMethod: AuthMethod;

  @Column({ nullable: true })
  lastLogin: Date;

  @Column({ nullable: true })
  lastLoginIp: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToOne(() => Wallet, (wallet) => wallet.user)
  wallet: Wallet;

  @OneToMany(() => Transaction, (transaction) => transaction.user)
  transactions: Transaction[];

  get fullName(): string {
    return `${this.firstName} ${this.lastName}`;
  }

  @OneToMany(() => Notification, (notification) => notification.user, { cascade: true })
  notifications: Notification[];

  @OneToMany(() => UserDevice, (device) => device.user, { cascade: true })
  devices: UserDevice[];

  /** The user's own code for inviting friends; made the first time they open the invite screen. */
  @Index('UQ_users_invite_code', { unique: true, where: '"inviteCode" IS NOT NULL' })
  @Column({ type: 'varchar', length: 12, nullable: true })
  inviteCode: string | null;

  @Column({ default: 0 })
  tokenVersion: number;

  getActiveDevices(): UserDevice[] {
    return this.devices?.filter((d) => d.isActive) || [];
  }

  @BeforeInsert()
  @BeforeUpdate()
  async hashPassword() {
    if (this.password) {
      this.password = await bcrypt.hash(this.password, 10);
    }
  }
}
