import { CmsConfigModule } from '@configuration/cms';
import { JWTConfigModule } from '@configuration/jwt';
import { CmsAuditLog } from '@modules/database/entities/cms-audit-log.entity';
import { CmsSession } from '@modules/database/entities/cms-session.entity';
import { CMSUser } from '@modules/database/entities/cms-user.entity';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CmsAuditService } from './cms-audit.service';
import { CmsAuthGuard } from './cms-auth.guard';
import { CmsAuthService } from './cms-auth.service';
import { CmsSessionService } from './cms-session.service';
import { CmsTokenService } from './cms-token.service';
import { CmsUsersService } from './cms-users.service';

/**
 * CMS foundation (Phase B): its own accounts, sign-in, sessions, guard and audit log. Shares the database and domain
 * services with the app, and nothing from customer auth. Routes live in src/controllers/cms/ under /cms/*.
 */
@Module({
  imports: [
    CmsConfigModule,
    JWTConfigModule,
    MonitoringModule,
    TypeOrmModule.forFeature([CMSUser, CmsSession, CmsAuditLog]),
  ],
  providers: [CmsTokenService, CmsSessionService, CmsAuditService, CmsUsersService, CmsAuthService, CmsAuthGuard],
  exports: [CmsTokenService, CmsSessionService, CmsAuditService, CmsUsersService, CmsAuthService, CmsAuthGuard],
})
export class CmsModule {}
