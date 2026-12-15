import { MonitoringService } from '@modules/monitoring';
import { Injectable, NotFoundException, NotImplementedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes, ErrorMessages } from '@shared/constants';
import { Repository } from 'typeorm';
import { Invitation, InvitationStatus } from '../../database/entities/invitation.entity';
import { UserReferralStats } from '../../database/entities/user-referral-stats.entity';
import { User } from '../../database/entities/user.entity';
import { WalletService } from '../../wallet/wallet.service';
import { InvitationConfigService } from './invitation-config.service';

/**
 * PARKED: InvitationsModule is not imported in AppModule and its entities are not registered
 * in DatabaseModule. The User entity no longer has referralCode / totalReferralEarnings /
 * referralCount, so referral-code flows are disabled until the feature is redesigned
 * (referral-code schema + atomic, idempotent reward credit tied to the invitation state change).
 */
const REFERRALS_DISABLED = 'Referrals are disabled pending redesign';

@Injectable()
export class InvitationsService {
  constructor(
    private readonly walletService: WalletService,
    private readonly monitoringService: MonitoringService,
    private readonly configService: InvitationConfigService,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
    @InjectRepository(Invitation) private readonly invitationRepository: Repository<Invitation>,
    @InjectRepository(UserReferralStats) private readonly referralStatsRepository: Repository<UserReferralStats>,
  ) {}

  /* eslint-disable @typescript-eslint/no-unused-vars -- parked stubs keep the controller-facing signatures */
  // TODO(referrals): needs a persisted, unique referral code (removed from User).
  async generateUserReferralCode(_userId: string): Promise<string> {
    throw new NotImplementedException(REFERRALS_DISABLED);
  }

  // TODO(referrals): Invitation.referralCode is NOT NULL and the inviter's code has no storage.
  async sendInvitation(_userId: string, _email?: string, _phone?: string): Promise<Invitation> {
    throw new NotImplementedException(REFERRALS_DISABLED);
  }

  // TODO(referrals): resolving the inviter by code requires the removed User.referralCode column.
  async acceptInvitation(_referralCode: string, _userId: string): Promise<Invitation> {
    throw new NotImplementedException(REFERRALS_DISABLED);
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */

  /**
   * WARNING: not safe to wire as-is. Each credit is its own transaction and the invitation update
   * is a separate write, so a crash between them leaves state inconsistent. The idempotency keys
   * prevent a double credit on retry, but the whole flow must become one transaction before use.
   */
  async payRewards(invitationId: string): Promise<void> {
    const invitation = await this.invitationRepository.findOne({
      where: { id: invitationId },
      relations: ['inviter', 'invitedUser'],
    });

    if (!invitation || invitation.status !== InvitationStatus.ACCEPTED) return;

    // Invitation amounts are decimal columns (pg returns strings); creditWallet expects a number.
    const inviterReward = Number(invitation.inviterRewardAmount);
    const inviteeReward = Number(invitation.inviteeRewardAmount);

    if (inviterReward > 0 && !invitation.inviterRewardTransactionId) {
      try {
        const { transaction } = await this.walletService.creditWallet({
          userId: invitation.inviterId,
          amount: inviterReward,
          description: 'Referral reward',
          reference: `referral-${invitation.id}`,
          idempotencyKey: `referral:inviter:${invitation.id}`,
          metadata: { provider: 'REFERRAL', invitationId: invitation.id },
        });

        invitation.inviterRewardTransactionId = transaction.id;
        await this.updateReferralStats(invitation.inviterId, 'totalEarnings', inviterReward);
      } catch (error) {
        this.monitoringService.error('Failed to pay inviter reward', { error: error.message });
      }
    }

    if (inviteeReward > 0 && invitation.invitedUser && !invitation.inviteeRewardTransactionId) {
      try {
        const { transaction } = await this.walletService.creditWallet({
          userId: invitation.invitedUserId,
          amount: inviteeReward,
          description: 'Welcome bonus',
          reference: `welcome-${invitation.id}`,
          idempotencyKey: `referral:invitee:${invitation.id}`,
          metadata: { provider: 'REFERRAL', invitationId: invitation.id },
        });
        invitation.inviteeRewardTransactionId = transaction.id;
      } catch (error) {
        this.monitoringService.error('Failed to pay invitee reward', { error: error.message });
      }
    }

    await this.invitationRepository.save(invitation);
  }

  private async updateReferralStats(userId: string, field: string, value: number): Promise<void> {
    await this.referralStatsRepository
      .createQueryBuilder()
      .update(UserReferralStats)
      .set({ [field]: () => `${field} + ${value}` })
      .where('userId = :userId', { userId })
      .execute();
  }

  async getUserReferralInfo(userId: string): Promise<any> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException(ErrorMessages[ErrorCodes.USER_NOT_FOUND]);
    }

    const stats = await this.referralStatsRepository.findOne({ where: { userId } });
    const config = await this.configService.getConfig();

    return {
      // No referral-code storage until the feature is redesigned.
      referralCode: null,
      totalEarnings: stats?.totalEarnings ?? 0,
      referralCount: stats?.successfulReferrals ?? 0,
      referralLink: null,
      stats: stats || {
        totalInvitesSent: 0,
        totalInvitesAccepted: 0,
        totalEarnings: 0,
        successfulReferrals: 0,
      },
      rewards: {
        inviterReward: config.INVITER_REWARD_AMOUNT || 100,
        inviteeReward: config.INVITEE_REWARD_AMOUNT || 50,
        currency: config.REWARD_CURRENCY || 'INR',
      },
    };
  }

  async getReferralHistory(userId: string, page: number = 1, limit: number = 20): Promise<any> {
    const [invitations, total] = await this.invitationRepository.findAndCount({
      where: { inviterId: userId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
      relations: ['invitedUser'],
    });

    return {
      invitations,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }
}
