import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { OTP } from './modules/auth/entities/otp.entity';
import { Banner } from './modules/banners/entities/banner.entity';
import { CMSUser } from './modules/cms/entities/cms-user.entity';
import { InvitationConfig } from './modules/invitations/entities/invitation-config.entity';
import { Invitation } from './modules/invitations/entities/invitation.entity';
import { UserReferralStats } from './modules/invitations/entities/user-referral-stats.entity';
import { NotificationPreference } from './modules/notifications/entities/notification-preference.entity';
import { Notification } from './modules/notifications/entities/notification.entity';
import { Payment } from './modules/payments/entities/payment.entity';
import { Circle } from './modules/plans/entities/circle.entity';
import { Operator } from './modules/plans/entities/operator.entity';
import { Plan } from './modules/plans/entities/plan.entity';
import { Transaction } from './modules/transactions/entities/transaction.entity';
import { User } from './modules/users/entities/user.entity';
import { Wallet } from './modules/wallet/entities/wallet.entity';

dotenv.config();

const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST || 'localhost',
  port: parseInt(process.env.POSTGRES_PORT) || 5432,
  username: process.env.POSTGRES_USER || 'postgres',
  password: process.env.POSTGRES_PASSWORD || 'root',
  database: process.env.POSTGRES_DB || 'onepe_be',
  ssl: process.env.POSTGRES_SSL === 'true',
  synchronize: false, // Always false for production
  logging: process.env.NODE_ENV === 'development' ? ['query', 'error'] : ['error'],
  entities: [
    User,
    CMSUser,
    Wallet,
    Transaction,
    Notification,
    NotificationPreference,
    OTP,
    Banner,
    Plan,
    Operator,
    Circle,
    Payment,
    UserReferralStats,
    InvitationConfig,
    Invitation,
  ],
  migrations: ['dist/scripts/migrations/*.js', 'dist/scripts/migrations/*.ts'],
  migrationsTableName: 'typeorm_migrations',
  migrationsRun: false, // Run manually for production safety

  // Production optimizations
  extra: {
    max: 20, // Maximum number of connections in the pool
    min: 5, // Minimum number of connections in the pool
    acquireTimeoutMillis: 60000, // Connection acquire timeout
    idleTimeoutMillis: 30000, // Connection idle timeout
  },
});

export default AppDataSource;
