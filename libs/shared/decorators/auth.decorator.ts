import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@shared/enums/user-enums';

export const Roles = (...roles: UserRole[]) => SetMetadata('roles', roles);

// import { SetMetadata } from '@nestjs/common';

// /**
//  * Metadata keys for authentication
//  */
// export const USER_AUTH_KEY = 'user_auth';
// export const CMS_AUTH_KEY = 'cms_auth';
// export const CMS_ROLE_KEY = 'cms_role';

// /**
//  * Decorator to restrict access to authenticated regular users only
//  */
// export const UserOnly = () => SetMetadata(USER_AUTH_KEY, true);

// /**
//  * Decorator to restrict access to authenticated CMS users only
//  */
// export const CMSOnly = () => SetMetadata(CMS_AUTH_KEY, true);

// /**
//  * Decorator to require specific CMS roles
//  */
// export const CMSRole = (...roles: string[]) => SetMetadata(CMS_ROLE_KEY, roles);

// /**
//  * Decorator for CMS Super Admin only
//  */
// export const SuperAdmin = () => CMSRole('super_admin');

// /**
//  * Decorator for CMS Admin and above
//  */
// export const CMSAdmin = () => CMSRole('super_admin', 'admin');

// /**
//  * Decorator for CMS Editor and above
//  */
// export const CMSEditor = () => CMSRole('super_admin', 'admin', 'editor');

// /**
//  * Decorator for any CMS user (including viewers)
//  */
// export const CMSUser = () => CMSRole('super_admin', 'admin', 'editor', 'viewer');
