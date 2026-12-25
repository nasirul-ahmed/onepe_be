import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { CMSRole } from '@shared/enums/cms-enums';
import { CmsActor } from './cms-audit.service';
import { actorFrom, CmsRequest } from './cms-request';

export const CMS_ROLES_KEY = 'cmsRoles';

/** Roles allowed on a CMS route (handler overrides controller). Without it, any signed-in CMS user passes. */
export const CmsRoles = (...roles: CMSRole[]) => SetMetadata(CMS_ROLES_KEY, roles);

/** Role sets used across the CMS controllers. */
export const CMS_EDITORS = [CMSRole.SUPER_ADMIN, CMSRole.ADMIN, CMSRole.EDITOR];
export const CMS_SUPER = [CMSRole.SUPER_ADMIN];
/** Payment gateway and recharge provider settings: they decide where customer money goes. */
export const CMS_ADMINS = [CMSRole.SUPER_ADMIN, CMSRole.ADMIN];

/** The acting CMS user with request IP and user agent, for the audit log. */
export const CurrentCmsActor = createParamDecorator((_: unknown, ctx: ExecutionContext): CmsActor =>
  actorFrom(ctx.switchToHttp().getRequest<CmsRequest>()),
);
