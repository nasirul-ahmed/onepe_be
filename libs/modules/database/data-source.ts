import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
// import { Transaction } from './entities/transaction.entity';
// import { CMSUser } from './entities/cms-user.entity';
// import { Invitation } from './entities/invitation.entity';
// import { OTP } from './entities/otp.entity';
// import { NotificationPreference } from './entities/notification-preference.entity';
// import { Wallet } from './entities/wallet.entity';
// import { Banner } from './entities/banner.entity';
// import { Plan } from './entities/plan.entity';
// import { Operator } from './entities/operator.entity';
// import { Circle } from './entities/circle.entity';
// import { Payment } from './entities/payment.entity';
// import { UserReferralStats } from './entities/user-referral-stats.entity';
// import { InvitationConfig } from './entities/invitation-config.entity';
// import { User } from './entities/user.entity';
// import { Notification } from './entities/notification.entity';

dotenv.config();

const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST || 'localhost',
  port: parseInt(process.env.POSTGRES_PORT) || 5432,
  username: process.env.POSTGRES_USER || 'postgres',
  password: process.env.POSTGRES_PASSWORD || 'root',
  database: process.env.POSTGRES_DB || 'onepe_dev',
  ssl: process.env.POSTGRES_SSL === 'true',
  synchronize: false, // Always false for production
  logging: process.env.NODE_ENV === 'development' ? ['query', 'error'] : ['error'],
  // entities: [
  //   User,
  //   CMSUser,
  //   Wallet,
  //   Transaction,
  //   Notification,
  //   NotificationPreference,
  //   OTP,
  //   Banner,
  //   Plan,
  //   Operator,
  //   Circle,
  //   Payment,
  //   UserReferralStats,
  //   InvitationConfig,
  //   Invitation,
  // ],
  // entities: [__dirname + '/entities/*.{ts,js}'],
  entities: [__dirname + '/../../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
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
