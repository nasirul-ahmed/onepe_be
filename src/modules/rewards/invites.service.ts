import { AppConfigService } from '@configuration/app';
import { NotPaidReason, Referral } from '@modules/database/entities/referral.entity';
import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { User } from '@modules/database/entities/user.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { RewardAccountEmpty, RewardAccountService } from '@modules/reward-account/reward-account.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, ErrorCodes } from '@shared/constants/error-codes';
import { UserStatus } from '@shared/enums/user-enums';
import { WalletStatus } from '@shared/enums/wallet.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { DAY_MS } from '@shared/helpers/india-time';
import { randomInt } from 'crypto';
import { DataSource, EntityManager, IsNull, Not } from 'typeorm';
import { lockCampaign } from './reward-campaign.lock';
import { phoneHasEarned, rememberPhones, sharePhone } from './reward-phones';

/** How long a new account can still say who invited it. */
export const CLAIM_WINDOW_DAYS = 7;
/** How long the friend then has to make the first payment. */
export const PAY_WINDOW_DAYS = 28;
/** No 0/O, 1/I/L: people read these codes to each other. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 7;
const FRIENDS_SHOWN = 50;
const SWEEP_BATCH = 100;

const makeCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const maskPhone = (phone: string | null) => (phone ? `••••••${phone.slice(-4)}` : 'New user');

/**
 * SQL: order `o` counts for invite `r`. The time it was made decides, not when it was confirmed. Paying a credit card
 * doesn't count: the money could go to the friend's own card, at no cost.
 */
const COUNTS = `o."userId" = r."inviteeId" AND o."serviceType" <> '${ServiceType.CREDIT_CARD_BILL}'
  AND round(o.amount * 100) >= r."minPaymentPaise" AND o."createdAt" BETWEEN r."createdAt" AND r."expiresAt"`;

const refuse = (code: ErrorCode, message: string) =>
  new ClientError({
    context: InvitesService.name,
    code,
    httpCode: HttpStatus.UNPROCESSABLE_ENTITY,
    public: { message },
  });

/**
 * Invites. A new user enters a code (`waiting`); the friend's first payment earns the reward (`earned`); then it is
 * paid (`paid`). Earning and paying are separate steps, so an invite earned while the account is empty keeps waiting
 * for its money.
 *
 * Money rules: one inviter per new user (unique invitee); an invite is paid only while its row is locked and `earned`,
 * so once (also wallet key `invite:<referralId>`); limits and the budget are checked under the campaign's lock.
 * Lock order: campaign, referral, wallet, rewards account.
 */
@Injectable()
export class InvitesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly account: RewardAccountService,
    private readonly appConfig: AppConfigService,
    private readonly monitor: MonitoringService,
  ) {}

  async mine(userId: string) {
    const m = this.dataSource.manager;
    const code = await this.codeOf(userId);
    const [friends, [totals], campaign, canClaim, freePaise] = await Promise.all([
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
      this.account.freePaise(),
    ]);
    // Don't promise money that the budget or the rewards account doesn't have.
    const isPaying =
      !!campaign?.isActive &&
      campaign.spentPaise + campaign.amountPaise <= campaign.budgetPaise &&
      campaign.amountPaise <= freePaise;
    return {
      code,
      link: `${this.appConfig.frontedBaseURL}/invite?code=${code}`,
      rewardPaise: isPaying ? campaign.amountPaise : 0,
      minPaymentPaise: campaign?.minAmountPaise ?? 0,
      payWindowDays: PAY_WINDOW_DAYS,
      monthlyLimit: campaign?.monthlyLimitPerUser ?? 0,
      friendsJoined: totals.joined as number,
      earnedPaise: Number(totals.earned),
      canClaim,
      friends: friends.map((f) => ({
        name: maskPhone(f.invitee?.phone ?? null),
        joinedAt: f.createdAt,
        status: f.status,
        /** The reward promised, or paid. */
        rewardPaise: f.offeredPaise,
        /** Waiting friends: the last moment for their first payment. */
        payBefore: f.expiresAt,
        minPaymentPaise: f.minPaymentPaise,
        // Other reasons aren't told: they would help someone work around them.
        isLimitReached: f.closedReason === 'monthly_limit' || f.closedReason === 'yearly_limit',
      })),
    };
  }

  /** Says who invited this new user. Sending the same code again is fine and changes nothing. */
  async claim(userId: string, rawCode: string): Promise<{ claimed: true }> {
    const code = rawCode.trim().toUpperCase();
    await this.dataSource.transaction(async (m) => {
      const campaign = await lockCampaign(m, RewardTrigger.INVITE);

      const existing = await m.findOneBy(Referral, { inviteeId: userId });
      if (existing?.code === code) return;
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

      const now = Date.now();
      const isRewarded = !!campaign?.isActive && campaign.amountPaise > 0;
      await m.save(
        m.create(Referral, {
          inviterId: inviter.id,
          inviteeId: userId,
          code,
          expiresAt: new Date(now + PAY_WINDOW_DAYS * DAY_MS),
          minPaymentPaise: campaign?.minAmountPaise ?? 0,
          ...(isRewarded
            ? { status: 'waiting', offeredPaise: campaign.amountPaise }
            : { status: 'not_paid', closedReason: 'rewards_off', closedAt: new Date(now) }),
        }),
      );
    });
    return { claimed: true };
  }

  /** After a payment: if it is the first that counts for the friend's inviter, pay the inviter. */
  async onPayment(orderId: string): Promise<void> {
    const order = await this.dataSource.manager.findOne(ServiceOrder, {
      where: { id: orderId },
      select: ['id', 'userId'],
    });
    if (order && (await this.markEarned(order.userId))) await this.payEarned();
  }

  /** Finds payments an event missed, and pays earned invites that waited for money. Returns how many were paid. */
  async sweep(): Promise<number> {
    await this.markEarned();
    return this.payEarned();
  }

  /** First come, first served. An invite there is too little money for doesn't hold up smaller ones. */
  private async payEarned(): Promise<number> {
    const earned = await this.dataSource.getRepository(Referral).find({
      where: { status: 'earned' },
      order: { earnedAt: 'ASC', id: 'ASC' },
      select: ['id', 'offeredPaise'],
      take: SWEEP_BATCH,
    });
    let paid = 0;
    let tooMuchPaise = Infinity;
    for (const { id, offeredPaise } of earned) {
      if (offeredPaise >= tooMuchPaise) continue;
      try {
        const outcome = await this.pay(id);
        if (outcome === 'later') tooMuchPaise = offeredPaise;
        if (outcome === 'paid') paid += 1;
      } catch (error) {
        // One bad row must not keep everyone after it waiting.
        this.monitor.error('An invite could not be paid; the next sweep tries again', {
          context: InvitesService.name,
          error,
          data: { referralId: id },
        });
      }
    }
    return paid;
  }

  /**
   * Ends invites whose friend didn't pay in time. A payment made in time that is still open keeps the invite waiting;
   * the extra hour covers one that was being saved at the last second.
   */
  async expireOld(): Promise<number> {
    const [, expired] = await this.dataSource.query(
      `UPDATE referrals r SET status = 'expired', "closedAt" = now()
        WHERE r.status = 'waiting' AND r."expiresAt" < now() - interval '1 hour'
          AND NOT EXISTS (SELECT 1 FROM service_orders o WHERE ${COUNTS} AND o.status <> '${ServiceOrderStatus.FAILED}')`,
    );
    return expired;
  }

  /** Moves waiting invites with a payment that counts to `earned`: one friend's, or everyone's. Returns how many. */
  private async markEarned(inviteeId?: string): Promise<number> {
    const [, moved] = await this.dataSource.query(
      `UPDATE referrals SET status = 'earned', "earnedAt" = now(), "sourceId" = found.order_id
         FROM (SELECT r.id AS referral_id, first.id AS order_id
                 FROM referrals r
                CROSS JOIN LATERAL (SELECT o.id FROM service_orders o
                                     WHERE ${COUNTS} AND o.status = '${ServiceOrderStatus.SUCCESS}'
                                     ORDER BY o."createdAt" LIMIT 1) first
                WHERE r.status = 'waiting' ${inviteeId ? 'AND r."inviteeId" = $1' : ''}) found
        WHERE referrals.id = found.referral_id AND referrals.status = 'waiting'`,
      inviteeId ? [inviteeId] : [],
    );
    return moved;
  }

  /** `later`: the campaign is off, or the budget or the rewards account has too little. The invite stays `earned`. */
  private async pay(referralId: string): Promise<'paid' | 'not_paid' | 'later'> {
    const settle = async (m: EntityManager) => {
      const campaign = await lockCampaign(m, RewardTrigger.INVITE);
      const referral = await m.findOne(Referral, {
        where: { id: referralId, status: 'earned' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!referral) return 'not_paid'; // settled a moment ago by another request
      const amountPaise = referral.offeredPaise;
      if (!campaign?.isActive || campaign.spentPaise + amountPaise > campaign.budgetPaise) return 'later';

      const reason = await this.whyNotPaid(m, referral, campaign);
      if (reason) {
        await m.update(
          Referral,
          { id: referralId },
          { status: 'not_paid', closedReason: reason, closedAt: new Date() },
        );
        return 'not_paid';
      }
      await m.update(Referral, { id: referralId }, { status: 'paid', rewardPaise: amountPaise, closedAt: new Date() });
      await rememberPhones(m, referral.inviteeId, RewardTrigger.INVITE);
      await m.increment(RewardCampaign, { trigger: RewardTrigger.INVITE }, 'spentPaise', amountPaise);
      await this.account.pay(m, {
        kind: 'invite',
        sourceId: referralId,
        userId: referral.inviterId,
        amountPaise,
        trigger: RewardTrigger.INVITE,
        isReserved: false,
      });
      return 'paid';
    };
    try {
      return await this.dataSource.transaction(settle);
    } catch (error) {
      if (error instanceof RewardAccountEmpty) return 'later';
      throw error;
    }
  }

  /** Under the campaign's lock, so two friends paying at once can't both take the last place. */
  private async whyNotPaid(
    m: EntityManager,
    { inviterId, inviteeId, offeredPaise, earnedAt }: Referral,
    { monthlyLimitPerUser }: RewardCampaign,
  ): Promise<NotPaidReason | null> {
    const canReceive =
      (await m.existsBy(User, { id: inviterId, status: UserStatus.ACTIVE })) &&
      (await m.existsBy(Wallet, { userId: inviterId, status: WalletStatus.ACTIVE }));
    if (!canReceive) return 'account_blocked';

    const [{ used }] = await m.query(`SELECT ${phoneHasEarned('$1', '$2')} OR ${sharePhone('$1', '$3')} AS used`, [
      inviteeId,
      RewardTrigger.INVITE,
      inviterId,
    ]);
    if (used) return 'phone_used';

    const [{ paid }] = await m.query(
      `SELECT count(*)::int AS paid FROM referrals
        WHERE "inviterId" = $1 AND status = 'paid'
          AND date_trunc('month', "earnedAt" AT TIME ZONE 'Asia/Kolkata')
            = date_trunc('month', $2::timestamptz AT TIME ZONE 'Asia/Kolkata')`,
      [inviterId, earnedAt],
    );
    if (paid >= monthlyLimitPerUser) return 'monthly_limit';

    return (await this.account.roomThisYear(m, inviterId)) < offeredPaise ? 'yearly_limit' : null;
  }

  /** A new account that has not said who invited it and has no payment yet, also none that is still open. */
  private async canClaim(m: EntityManager, userId: string): Promise<boolean> {
    // users.createdAt has no time zone and holds UTC.
    const [{ recent }] = await m.query(
      `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1
                         AND "createdAt" > (now() AT TIME ZONE 'UTC') - make_interval(days => $2)) AS recent`,
      [userId, CLAIM_WINDOW_DAYS],
    );
    if (!recent || (await m.existsBy(Referral, { inviteeId: userId }))) return false;
    return !(await m.existsBy(ServiceOrder, { userId, status: Not(ServiceOrderStatus.FAILED) }));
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
