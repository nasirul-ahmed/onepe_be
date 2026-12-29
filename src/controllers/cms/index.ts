import { CmsAuditLogController } from './cms-audit-log.controller';
import { CmsAuthController } from './cms-auth.controller';
import {
  CmsCustomersController,
  CmsLedgerController,
  CmsSearchController,
  CmsTransactionsController,
} from './cms-back-office.controller';
import { CmsBankChecksController } from './cms-bank-checks.controller';
import {
  CmsAppServicesController,
  CmsBannersController,
  CmsProviderStatsController,
  CmsSearchItemsController,
} from './cms-catalogue.controller';
import {
  CmsAlertsController,
  CmsFlaggedTopupsController,
  CmsMoneyActionsController,
  CmsRechargeQueueController,
} from './cms-money-actions.controller';
import { CmsPaymentGatewaysController, CmsRechargeProvidersController } from './cms-payment-config.controller';
import { CmsPlanPriceAlertsController } from './cms-plan-price-alerts.controller';
import { CmsDashboardController, CmsReportsController } from './cms-reports.controller';
import {
  CmsBillersController,
  CmsCustomerRewardsController,
  CmsRewardAccountController,
  CmsRewardReportsController,
  CmsRewardsController,
} from './cms-rewards.controller';
import { CmsUsersController } from './cms-users.controller';

/** Every `/cms/*` controller (Phase B; payment config: Phase C; back office: BO1+). */
export const CMS_CONTROLLERS = [
  CmsAuthController,
  CmsUsersController,
  CmsBannersController,
  CmsAppServicesController,
  CmsSearchItemsController,
  CmsProviderStatsController,
  CmsAuditLogController,
  CmsPaymentGatewaysController,
  CmsRechargeProvidersController,
  CmsSearchController,
  CmsCustomersController,
  CmsTransactionsController,
  CmsLedgerController,
  CmsDashboardController,
  CmsReportsController,
  CmsMoneyActionsController,
  CmsRechargeQueueController,
  CmsFlaggedTopupsController,
  CmsAlertsController,
  CmsBankChecksController,
  CmsPlanPriceAlertsController,
  CmsBillersController,
  CmsRewardsController,
  CmsRewardAccountController,
  CmsRewardReportsController,
  CmsCustomerRewardsController,
];
