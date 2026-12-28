import { AppConfigService } from '@configuration/app';
import { Referral } from '@modules/database/entities/referral.entity';
import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { ServiceOrder, ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { User } from '@modules/database/entities/user.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { WalletService } from '@modules/wallet/wallet.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, ErrorCodes } from '@shared/constants/error-codes';
import { UserStatus } from '@shared/enums/user-enums';
import { WalletStatus } from '@shared/enums/wallet.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { randomInt } from 'crypto';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { lockCampaign, REWARD_PROVIDER } from './reward-campaign.lock';

/** How long a new account can still say who invited it. */
export const CLAIM_WINDOW_DAYS = 7;
/** No 0/O, 1/I/L: people read these codes to each other. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 7;
const FRIENDS_SHOWN = 50;

const makeCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const maskPhone = (phone: string | null) => (phone ? `••••••${phone.slice(-4)}` : 'New user');

const refuse = (code: ErrorCode, message: string) =>
  new ClientError({
    context: InvitesService.name,
    code,
    httpCode: HttpStatus.UNPROCESSABLE_ENTITY,
    public: { message },
  });

/**
 * Invite codes. When a new user enters a code, the inviter gets money straight away (campaign INVITE).
 *
 * Money rules: one inviter per new user (unique invitee), one payment per invite (wallet key `invite:<referralId>`),
 * and the monthly limit and budget are checked under the campaign's row lock. The invite, the budget and the wallet
 * credit commit together. Lock order: campaign, referral, wallet.
 */
@Injectable()
export class InvitesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly appConfig: AppConfigService,
    private readonly monitor: MonitoringService,
  ) {}

  async mine(userId: string) {
    const m = this.dataSource.manager;
    const code = await this.codeOf(userId);
    const [friends, [totals], campaign, canClaim] = await Promise.all([
      m.find(Referral, {
        where: { inviterId: userId },
        relations: ['invitee'],
        order: { createdAt: 'DESC' },
        take: FRIENDS_SHOWN,
      }),
      m.query(
        `SELECT count(*)::int AS joined, COALESCE(sum("rewardPaise"), 0)::bigint AS earned FROM referrals WHERE "inviterId" = $1`,
        [userId],
      ),
      m.findOneBy(RewardCampaign, { trigger: RewardTrigger.INVITE }),
      this.canClaim(m, userId),
    ]);
    const isPaying = !!campaign?.isActive && campaign.spentPaise + campaign.amountPaise <= campaign.budgetPaise;
    return {
      code,
      link: `${this.appConfig.frontedBaseURL}/invite?code=${code}`,
      rewardPaise: isPaying ? campaign.amountPaise : 0,
      monthlyLimit: campaign?.monthlyLimitPerUser ?? 0,
      friendsJoined: totals.joined as number,
      earnedPaise: Number(totals.earned),
      canClaim,
      friends: friends.map((f) => ({
        name: maskPhone(f.invitee?.phone ?? null),
        joinedAt: f.createdAt,
        rewardPaise: f.rewardPaise,
      })),
    };
  }

  /** Says who invited this new user. Sending the same code again is fine and pays nothing more. */
  async claim(userId: string, rawCode: string): Promise<{ claimed: true }> {
    const code = rawCode.trim().toUpperCase();
    const rewardPaise = await this.dataSource.transaction(async (m) => {
      const campaign = await lockCampaign(m, RewardTrigger.INVITE);

      const existing = await m.findOneBy(Referral, { inviteeId: userId });
      if (existing?.code === code) return 0;
      if (existing || !(await this.canClaim(m, userId))) {
        throw refuse(ErrorCodes.INVITE_NOT_ALLOWED, 'Invite codes only work for new accounts, and only once.');
      }

      const inviter = await m.findOneBy(User, { inviteCode: code });
      // A blocked inviter, your own code, and inviting back the person who invited you get the same answer.
      const isUsable =
        inviter &&
        inviter.id !== userId &&
        inviter.status === UserStatus.ACTIVE &&
        !(await m.existsBy(Referral, { inviterId: userId, inviteeId: inviter.id }));
      if (!isUsable) throw refuse(ErrorCodes.INVITE_CODE_INVALID, "This invite code isn't valid.");

      const reward = campaign && (await this.mayPay(m, campaign, inviter.id)) ? campaign.amountPaise : 0;
      const referral = await m.save(
        m.create(Referral, { inviterId: inviter.id, inviteeId: userId, code, rewardPaise: reward }),
      );
      if (!reward) return 0;

      await m.increment(RewardCampaign, { trigger: RewardTrigger.INVITE }, 'spentPaise', reward);
      await this.walletService.creditWallet(
        {
          userId: inviter.id,
          amount: reward,
          description: 'Invite reward',
          reference: `INV_${referral.id}`,
          idempotencyKey: `invite:${referral.id}`,
          metadata: { provider: REWARD_PROVIDER, trigger: RewardTrigger.INVITE, referralId: referral.id },
        },
        m,
      );
      return reward;
    });
    this.monitor.info(`Invite code used, inviter paid ${rewardPaise} paise`);
    return { claimed: true };
  }

  /** Under the campaign lock, so two friends joining at once can't both take the last place. */
  private async mayPay(m: EntityManager, campaign: RewardCampaign, inviterId: string): Promise<boolean> {
    const { isActive, amountPaise, spentPaise, budgetPaise, monthlyLimitPerUser } = campaign;
    if (!isActive || amountPaise <= 0 || spentPaise + amountPaise > budgetPaise) return false;
    if (!(await m.existsBy(Wallet, { userId: inviterId, status: WalletStatus.ACTIVE }))) return false;
    const [{ paid }] = await m.query(
      `SELECT count(*)::int AS paid FROM referrals
        WHERE "inviterId" = $1 AND "rewardPaise" > 0
          AND "createdAt" >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`,
      [inviterId],
    );
    return paid < monthlyLimitPerUser;
  }

  /** A new account that has not said who invited it and has not paid for anything yet. */
  private async canClaim(m: EntityManager, userId: string): Promise<boolean> {
    // users.createdAt has no time zone and holds UTC.
    const [{ recent }] = await m.query(
      `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1
                         AND "createdAt" > (now() AT TIME ZONE 'UTC') - make_interval(days => $2)) AS recent`,
      [userId, CLAIM_WINDOW_DAYS],
    );
    if (!recent || (await m.existsBy(Referral, { inviteeId: userId }))) return false;
    return !(await m.existsBy(ServiceOrder, { userId, status: ServiceOrderStatus.SUCCESS }));
  }

  private async codeOf(userId: string): Promise<string> {
    const users = this.dataSource.getRepository(User);
    for (let attempt = 0; attempt < 5; attempt++) {
      const { inviteCode } = await users.findOneOrFail({ where: { id: userId }, select: ['id', 'inviteCode'] });
      if (inviteCode) return inviteCode;
      try {
        // Only while it is still empty: of two requests at once, one sets it and both read the same code.
        await users.update({ id: userId, inviteCode: IsNull() }, { inviteCode: makeCode() });
      } catch (error) {
        if ((error as { code?: string }).code !== '23505') throw error; // someone else has this code: try another
      }
    }
    throw new Error('Could not make a unique invite code');
  }
}
