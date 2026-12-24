import { CmsAuditLogController } from './cms-audit-log.controller';
import { CmsAuthController } from './cms-auth.controller';
import {
  CmsAppServicesController,
  CmsBannersController,
  CmsProviderStatsController,
  CmsSearchItemsController,
} from './cms-catalogue.controller';
import { CmsUsersController } from './cms-users.controller';

/** Every `/cms/*` controller (Phase B). */
export const CMS_CONTROLLERS = [
  CmsAuthController,
  CmsUsersController,
  CmsBannersController,
  CmsAppServicesController,
  CmsSearchItemsController,
  CmsProviderStatsController,
  CmsAuditLogController,
];
