import { AppService } from './entities/app-service';
import { Banner } from './entities/banner.entity';
import { BillQuote } from './entities/bill-quote.entity';
import { Biller } from './entities/biller.entity';
import { CmsAuditLog } from './entities/cms-audit-log.entity';
import { CmsMoneyAction } from './entities/cms-money-action.entity';
import { CmsOwnerAlert } from './entities/cms-owner-alert.entity';
import { CmsSession } from './entities/cms-session.entity';
import { CMSUser } from './entities/cms-user.entity';
import { DailyBankCheck } from './entities/daily-bank-check.entity';
import { DailyMoneySnapshot } from './entities/daily-money-snapshot.entity';
import { MobilePlan } from './entities/mobile-plan.entity';
import { Notification } from './entities/notification.entity';
import { OperatorCircle } from './entities/operator-circle.entity';
import { OTP } from './entities/otp.entity';
import { PaymentGatewayEntity } from './entities/payment-gateway.entity';
import { PaymentWebhookEvent } from './entities/payment-webhook-event.entity';
import { PlanPriceAlert } from './entities/plan-price-alert.entity';
import { RechargeProviderEntity } from './entities/recharge-provider.entity';
import { Referral } from './entities/referral.entity';
import { RewardAccountEntry } from './entities/reward-account-entry.entity';
import { RewardAccount } from './entities/reward-account.entity';
import { RewardCampaign } from './entities/reward-campaign.entity';
import { RewardCouponCode } from './entities/reward-coupon-code.entity';
import { RewardDevice } from './entities/reward-device.entity';
import { RewardPrize } from './entities/reward-prize.entity';
import { ScratchCard } from './entities/scratch-card.entity';
import { SearchItem } from './entities/search-item.entity';
import { ServiceOrder } from './entities/service-order.entity';
import { Transaction } from './entities/transaction.entity';
import { UserDevice } from './entities/user-devices.entity';
import { UserPreference } from './entities/user-preferences.entity';
import { UserSession } from './entities/user-session.entity';
import { User } from './entities/user.entity';
import { WalletLedger } from './entities/wallet-ledger.entity';
import { WalletTopups } from './entities/wallet-topups.entity';
import { Wallet } from './entities/wallet.entity';

/**
 * The one list of entities the app maps. Used by the runtime connection (database.module.ts) and the
 * TypeORM CLI (data-source.ts), so `migration:generate` diffs exactly what the app uses.
 * A new entity goes here AND gets a migration.
 */
export const DATABASE_ENTITIES = [
  User,
  OTP,
  Wallet,
  WalletLedger,
  Transaction,
  UserDevice,
  Notification,
  WalletTopups,
  UserSession,
  Banner,
  SearchItem,
  AppService,
  UserPreference,
  ServiceOrder,
  MobilePlan,
  OperatorCircle,
  PaymentWebhookEvent,
  CMSUser,
  CmsSession,
  CmsAuditLog,
  PaymentGatewayEntity,
  RechargeProviderEntity,
  DailyMoneySnapshot,
  CmsOwnerAlert,
  CmsMoneyAction,
  DailyBankCheck,
  PlanPriceAlert,
  Biller,
  BillQuote,
  Referral,
  RewardCampaign,
  RewardPrize,
  ScratchCard,
  RewardCouponCode,
  RewardAccount,
  RewardAccountEntry,
  RewardDevice,
];
