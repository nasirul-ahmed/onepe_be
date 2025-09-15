import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { AuthMethod, UserRole, UserStatus } from '@shared/enums/user-enums';
import * as bcrypt from 'bcrypt';
import { Exclude } from 'class-transformer';
import { Invitation } from 'src/modules/invitations/entities/invitation.entity';
import { UserReferralStats } from 'src/modules/invitations/entities/user-referral-stats.entity';
import { NotificationPreference } from 'src/modules/notifications/entities/notification-preference.entity';
import { Notification } from 'src/modules/notifications/entities/notification.entity';
import { Transaction } from 'src/modules/transactions/entities/transaction.entity';
import { Wallet } from 'src/modules/wallet/entities/wallet.entity';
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

  @Column({ default: false })
  emailVerified: boolean;

  @Column({ default: false })
  phoneVerified: boolean;

  @Column({ nullable: true })
  emailVerificationToken: string;

  @Column({ nullable: true })
  phoneVerificationToken: string;

  @Column({ nullable: true })
  passwordResetToken: string;

  @Column({ nullable: true })
  passwordResetExpires: Date;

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

  @OneToMany(() => Transaction, (txn) => txn.wallet)
  transactions: Transaction[];

  // Virtual property for full name
  get fullName(): string {
    return `${this.firstName} ${this.lastName}`;
  }

  @BeforeInsert()
  @BeforeUpdate()
  async hashPassword() {
    if (this.password) {
      this.password = await bcrypt.hash(this.password, 10);
    }
  }

  @OneToMany(() => Notification, (notification) => notification.user)
  notifications: Notification[];

  @OneToMany(() => NotificationPreference, (preference) => preference.user)
  notificationPreferences: NotificationPreference[];

  // Push notification token for mobile devices
  @Column({ nullable: true })
  pushToken: string;

  @Column({ type: 'json', nullable: true })
  deviceInfo: {
    os: string;
    browser: string;
    deviceType: string;
  };

  // Notification preferences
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

  // Method to check if user can receive notifications
  canReceiveNotification(channel: NotificationChannel, category: NotificationCategory): boolean {
    if (!this.notificationSettings) return true;

    const channelEnabled = this.notificationSettings[`${channel.toString()}Notifications`];
    const categoryEnabled = this.notificationSettings[`${category.toString()}Alerts`];

    return channelEnabled !== false && categoryEnabled !== false;
  }

  // Method to update device information
  updateDeviceInfo(os: string, browser: string, deviceType: string) {
    this.deviceInfo = {
      os,
      browser,
      deviceType,
    };
  }

  // Method to update push token
  updatePushToken(token: string) {
    this.pushToken = token;
  }

  // Method to update notification settings
  updateNotificationSettings(settings: Partial<typeof this.notificationSettings>) {
    this.notificationSettings = {
      ...this.notificationSettings,
      ...settings,
    };
  }

  // invitations
  @OneToOne(() => UserReferralStats, (stats) => stats.user, { cascade: true })
  referralStats: UserReferralStats;

  @Column({ unique: true, nullable: true })
  referralCode: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  totalReferralEarnings: number;

  @Column({ default: 0 })
  referralCount: number;

  @Column({ nullable: true })
  referralCodeGeneratedAt: Date;

  @OneToMany(() => Invitation, (invitation) => invitation.inviter)
  sentInvitations: Invitation[];

  @OneToMany(() => Invitation, (invitation) => invitation.invitedUser)
  receivedInvitations: Invitation[];

  // Add this method to generate referral code
  generateReferralCode(): void {
    const base = this.email?.split('@')[0] || this.phone?.slice(-4) || 'USER';
    const random = Math.random().toString(36).substr(2, 4).toUpperCase();
    this.referralCode = `${base}${random}`.toUpperCase().substr(0, 10);
    this.referralCodeGeneratedAt = new Date();
  }
}
