import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes, ErrorMessages } from '@shared/constants';
import { TransactionType } from '@shared/enums/transaction.enum';
import { MonitoringService } from 'src/modules/monitoring';
import { In, Repository } from 'typeorm';
import { User } from '../../database/entities/user.entity';
import { WalletService } from '../../wallet/wallet.service';
import { Invitation, InvitationStatus } from '../../database/entities/invitation.entity';
import { UserReferralStats } from '../../database/entities/user-referral-stats.entity';
import { InvitationConfigService } from './invitation-config.service';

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

  async generateUserReferralCode(userId: string): Promise<string> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException(ErrorMessages[ErrorCodes.USER_NOT_FOUND]);

    if (user.referralCode) return user.referralCode;

    user.generateReferralCode();
    await this.userRepository.save(user);
    await this.initializeReferralStats(userId);

    return user.referralCode;
  }

  private async initializeReferralStats(userId: string): Promise<void> {
    const existingStats = await this.referralStatsRepository.findOne({ where: { userId } });
    if (!existingStats) {
      const stats = this.referralStatsRepository.create({ userId });
      await this.referralStatsRepository.save(stats);
    }
  }

  async sendInvitation(userId: string, email?: string, phone?: string): Promise<Invitation> {
    if (!email && !phone) throw new BadRequestException('Email or phone required');

    const inviter = await this.userRepository.findOne({ where: { id: userId } });
    if (!inviter) throw new NotFoundException(ErrorMessages[ErrorCodes.USER_NOT_FOUND]);

    if (!inviter.referralCode) await this.generateUserReferralCode(userId);

    const maxInvitations = await this.configService.getConfigValue('MAX_INVITATIONS_PER_USER', 50);
    const invitationCount = await this.invitationRepository.count({
      where: { inviterId: userId, status: In([InvitationStatus.PENDING, InvitationStatus.ACCEPTED]) },
    });

    if (invitationCount >= maxInvitations) throw new ForbiddenException('Maximum invitation limit reached');

    if (email) {
      const existing = await this.invitationRepository.findOne({
        where: { invitedEmail: email, status: In([InvitationStatus.PENDING, InvitationStatus.ACCEPTED]) },
      });
      if (existing) throw new BadRequestException('Invitation already sent to this email');
    }

    if (phone) {
      const existing = await this.invitationRepository.findOne({
        where: { invitedPhone: phone, status: In([InvitationStatus.PENDING, InvitationStatus.ACCEPTED]) },
      });
      if (existing) throw new BadRequestException('Invitation already sent to this phone');
    }

    const config = await this.configService.getConfig();
    const expiryDays = config.INVITATION_EXPIRY_DAYS || 7;

    const invitation = this.invitationRepository.create({
      referralCode: inviter.referralCode,
      invitedEmail: email,
      invitedPhone: phone,
      inviterId: userId,
      inviterRewardAmount: config.INVITER_REWARD_AMOUNT || 100,
      inviteeRewardAmount: config.INVITEE_REWARD_AMOUNT || 50,
      expiresAt: new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000),
      metadata: { platform: 'mobile_app' },
    });

    const savedInvitation = await this.invitationRepository.save(invitation);
    await this.updateReferralStats(userId, 'totalInvitesSent', 1);

    return savedInvitation;
  }

  async acceptInvitation(referralCode: string, userId: string): Promise<Invitation> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException(ErrorMessages[ErrorCodes.USER_NOT_FOUND]);

    if (user.referralCode === referralCode) throw new BadRequestException('Cannot use your own referral code');

    const inviter = await this.userRepository.findOne({ where: { referralCode } });
    if (!inviter) throw new BadRequestException('Invalid referral code');

    const existingInvitation = await this.invitationRepository.findOne({
      where: { inviterId: inviter.id, invitedEmail: user.email },
    });
    if (existingInvitation) throw new BadRequestException('Already invited by this user');

    const config = await this.configService.getConfig();
    const expiryDays = config.INVITATION_EXPIRY_DAYS || 7;

    const invitation = this.invitationRepository.create({
      referralCode,
      invitedEmail: user.email,
      invitedPhone: user.phone,
      inviterId: inviter.id,
      invitedUserId: user.id,
      inviterRewardAmount: config.INVITER_REWARD_AMOUNT || 100,
      inviteeRewardAmount: config.INVITEE_REWARD_AMOUNT || 50,
      status: InvitationStatus.ACCEPTED,
      acceptedAt: new Date(),
      expiresAt: new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000),
      metadata: { acceptedVia: 'signup' },
    });

    const savedInvitation = await this.invitationRepository.save(invitation);
    await this.processRewards(savedInvitation);
    await this.updateReferralStats(inviter.id, 'totalInvitesAccepted', 1);
    await this.updateReferralStats(inviter.id, 'successfulReferrals', 1);

    return savedInvitation;
  }

  private async processRewards(invitation: Invitation): Promise<void> {
    const config = await this.configService.getConfig();
    if (config.AUTO_APPROVE_REWARDS !== false) await this.payRewards(invitation.id);
  }

  async payRewards(invitationId: string): Promise<void> {
    const invitation = await this.invitationRepository.findOne({
      where: { id: invitationId },
      relations: ['inviter', 'invitedUser'],
    });

    if (!invitation || invitation.status !== InvitationStatus.ACCEPTED) return;

    if (invitation.inviterRewardAmount > 0) {
      try {
        const transaction = await this.walletService.updateBalance(
          invitation.inviterId,
          invitation.inviterRewardAmount,
          TransactionType.CREDIT,
          'Referral reward',
          `referral-${invitation.referralCode}`,
        );

        invitation.inviterRewardTransactionId = transaction.transaction.id;
        await this.userRepository.increment(
          { id: invitation.inviterId },
          'totalReferralEarnings',
          invitation.inviterRewardAmount,
        );
        await this.updateReferralStats(invitation.inviterId, 'totalEarnings', invitation.inviterRewardAmount);
      } catch (error) {
        this.monitoringService.error('Failed to pay inviter reward', { error: error.message });
      }
    }

    if (invitation.inviteeRewardAmount > 0 && invitation.invitedUser) {
      try {
        const transaction = await this.walletService.updateBalance(
          invitation.invitedUserId,
          invitation.inviteeRewardAmount,
          TransactionType.CREDIT,
          'Welcome bonus',
          `welcome-${invitation.referralCode}`,
        );
        invitation.inviteeRewardTransactionId = transaction.transaction.id;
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
      referralCode: user.referralCode,
      totalEarnings: user.totalReferralEarnings,
      referralCount: user.referralCount,
      referralLink: `${config.APP_URL}/signup?ref=${user.referralCode}`,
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
