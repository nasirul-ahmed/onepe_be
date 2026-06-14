import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { UsersModule } from '../users/users.module';
import { WalletModule } from '../wallet/wallet.module';
import { InvitationConfig } from '../database/entities/invitation-config.entity';
import { Invitation } from '../database/entities/invitation.entity';
import { UserReferralStats } from '../database/entities/user-referral-stats.entity';
import { InvitationsController } from './invitation.controller';
import { InvitationConfigService } from './services/invitation-config.service';
import { InvitationsService } from './services/invitations.service';
import { User } from '@modules/database/entities/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Invitation, InvitationConfig, UserReferralStats, User]),
    forwardRef(() => UsersModule),
    forwardRef(() => WalletModule),
    MonitoringModule,
    CacheModule,
  ],
  providers: [InvitationsService, InvitationConfigService],
  controllers: [InvitationsController],
  exports: [InvitationsService, InvitationConfigService],
})
export class InvitationsModule {}
