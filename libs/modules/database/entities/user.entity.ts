import { Wallet } from '@modules/database/entities/wallet.entity';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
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
import { NotificationPreference } from './notification-preference.entity';
import { Notification } from './notification.entity';
import { Transaction } from './transaction.entity';
import { UserDevice } from './user-devices.entity';

@Entity('users')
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

  @OneToMany(() => NotificationPreference, (preference) => preference.user)
  notificationPreferences: NotificationPreference[];

  @Column({ type: 'json', nullable: true })
  notificationSettings: {
    emailNotifications: boolean;
    pushNotifications: boolean; // for now we will use push for mobile
    smsNotifications: boolean;
    inAppNotifications: boolean;
    transactionAlerts: boolean;
    securityAlerts: boolean;
    promotionalAlerts: boolean;
  };

  @OneToMany(() => UserDevice, (device) => device.user, { cascade: true })
  devices: UserDevice[];

  @Column({ default: 0 })
  tokenVersion: number;

  @Column({ nullable: true })
  refreshToken: string;

  canReceiveNotification(channel: NotificationChannel, category: NotificationCategory): boolean {
    if (!this.notificationSettings) return true;

    const channelEnabled = this.notificationSettings[`${channel.toString()}Notifications`];
    const categoryEnabled = this.notificationSettings[`${category.toString()}Alerts`];

    return channelEnabled !== false && categoryEnabled !== false;
  }

  addDevice(deviceData: Partial<UserDevice>): UserDevice {
    const device = new UserDevice();
    Object.assign(device, {
      ...deviceData,
      user: this,
      lastActiveAt: new Date(),
      isActive: true,
    });

    if (!this.devices) {
      this.devices = [];
    }

    this.devices.push(device);
    return device;
  }

  async invalidateDevice(deviceToken: string) {
    const device = this.devices?.find((d) => d.deviceToken === deviceToken);
    if (device) {
      device.isActive = false;
      device.invalidatedAt = new Date();
    }
  }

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
