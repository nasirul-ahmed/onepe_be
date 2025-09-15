import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '../cache/cache.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { UsersModule } from '../users/users.module';
import { WalletModule } from '../wallet/wallet.module';
import { InvitationConfig } from './entities/invitation-config.entity';
import { Invitation } from './entities/invitation.entity';
import { UserReferralStats } from './entities/user-referral-stats.entity';
import { InvitationsController } from './invitation.controller';
import { InvitationConfigService } from './services/invitation-config.service';
import { InvitationsService } from './services/invitations.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Invitation, InvitationConfig, UserReferralStats]),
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
