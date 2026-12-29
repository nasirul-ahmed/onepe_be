import { OwnerAlertsService } from '@modules/back-office/owner-alerts.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardCouponCode } from '@modules/database/entities/reward-coupon-code.entity';
import { RewardPrize } from '@modules/database/entities/reward-prize.entity';
import { UNOPENED_CARD } from '@modules/database/entities/scratch-card.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager, Not } from 'typeorm';
import type { CampaignPatchDto, PrizeDto, PrizePatchDto } from '../../dtos/cms/cms-rewards.dto';
import { lockCampaign } from './reward-campaign.lock';

const notFound = () => cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND);
const rule = (message: string) => cmsError(ErrorCodes.CMS_REWARD_RULE, HttpStatus.CONFLICT, message);

const NAMES: Record<RewardTrigger, string> = {
  [RewardTrigger.INVITE]: 'Invite a friend',
  [RewardTrigger.FIRST_RECHARGE]: 'First recharge',
  [RewardTrigger.FIRST_TOPUP]: 'First top-up',
};

/**
 * Reward settings for the CMS. They decide how much of OnePe's own money is given away, so every change is audited and
 * reported to the owner. Cards already given keep their prize.
 */
@Injectable()
export class RewardsAdminService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: CmsAuditService,
    private readonly alerts: OwnerAlertsService,
  ) {}

  async overview() {
    const [campaigns, prizes, stats, codes] = await Promise.all([
      this.dataSource.getRepository(RewardCampaign).find(),
      this.dataSource.getRepository(RewardPrize).find({ order: { createdAt: 'ASC', id: 'ASC' } }),
      this.dataSource.query(
        `SELECT trigger, count(*)::int AS given, count("scratchedAt")::int AS opened,
                count(*) FILTER (WHERE ${UNOPENED_CARD})::int AS waiting,
                COALESCE(sum("amountPaise") FILTER (WHERE "scratchedAt" IS NOT NULL), 0)::bigint AS paid
           FROM scratch_cards GROUP BY trigger
          UNION ALL
         SELECT 'INVITE', count(*)::int, count(*) FILTER (WHERE status = 'paid')::int,
                count(*) FILTER (WHERE status IN ('waiting', 'earned'))::int, COALESCE(sum("rewardPaise"), 0)::bigint
           FROM referrals`,
      ),
      this.dataSource.query(
        `SELECT "prizeId" AS id, count(*) FILTER (WHERE "cardId" IS NULL)::int AS free FROM reward_coupon_codes GROUP BY 1`,
      ),
    ]);
    const freeCodes = new Map<string, number>(codes.map((c: { id: string; free: number }) => [c.id, c.free]));
    return Object.values(RewardTrigger)
      .map((trigger) => campaigns.find((c) => c.trigger === trigger))
      .filter((c): c is RewardCampaign => !!c)
      .map((campaign) => {
        const own = stats.find((s: { trigger: string }) => s.trigger === campaign.trigger);
        return {
          ...campaign,
          name: NAMES[campaign.trigger],
          /** Cards given, or friends who joined. */
          given: own?.given ?? 0,
          /** Cards scratched, or invites that were paid. */
          opened: own?.opened ?? 0,
          /** Cards still to scratch, or invites waiting for a payment or for money. */
          waiting: own?.waiting ?? 0,
          paidPaise: Number(own?.paid ?? 0),
          prizes: prizes
            .filter((p) => p.trigger === campaign.trigger)
            .map((p) => ({ ...p, freeCodes: p.usesUniqueCodes ? (freeCodes.get(p.id) ?? 0) : null })),
        };
      });
  }

  updateCampaign(actor: CmsActor, trigger: RewardTrigger, patch: CampaignPatchDto) {
    return this.audit.audited(actor, 'reward_campaign.update', 'reward_campaign', async (m) => {
      const before = await lockCampaign(m, trigger);
      if (!before) throw notFound();
      const after = m.create(RewardCampaign, { ...before, ...patch });
      if (after.budgetPaise < after.spentPaise) {
        throw rule(`The budget can't be less than the ${formatPaise(after.spentPaise)} already given or promised.`);
      }
      await m.save(after);
      await this.tellOwner(
        m,
        actor,
        trigger,
        `${NAMES[trigger]} rewards: ${after.isActive ? 'on' : 'off'}, budget ${formatPaise(after.budgetPaise)}` +
          (trigger === RewardTrigger.INVITE ? `, ${formatPaise(after.amountPaise)} per friend` : ''),
      );
      return { result: after, entityId: trigger, before, after };
    });
  }

  addPrize(actor: CmsActor, trigger: RewardTrigger, dto: PrizeDto) {
    return this.audit.audited(actor, 'reward_prize.create', 'reward_prize', async (m) => {
      if (trigger === RewardTrigger.INVITE) throw rule('Invites pay money directly and have no scratch card prizes.');
      if (!(await lockCampaign(m, trigger))) throw notFound();
      const prize = m.create(RewardPrize, { ...dto, trigger, validUntil: dto.validUntil ?? null });
      this.check(prize);
      if (prize.isActive !== false) await this.switchOffOthers(m, trigger);
      const saved = await m.save(prize);
      await this.tellOwner(m, actor, saved.id, `New ${NAMES[trigger]} prize: ${saved.title}`);
      return { result: saved, entityId: saved.id, after: saved };
    });
  }

  updatePrize(actor: CmsActor, id: string, patch: PrizePatchDto) {
    return this.audit.audited(actor, 'reward_prize.update', 'reward_prize', async (m) => {
      const known = await m.findOneBy(RewardPrize, { id });
      if (!known) throw notFound();
      // Same order as giving a card: campaign first. Then read again, now that nobody can change it.
      await lockCampaign(m, known.trigger);
      const before = await m.findOneByOrFail(RewardPrize, { id });
      const after = m.create(RewardPrize, { ...before, ...patch });
      this.check(after);
      if (after.isActive) await this.switchOffOthers(m, after.trigger, id);
      await m.save(after);
      await this.tellOwner(m, actor, id, `Prize changed: ${after.title} (${after.isActive ? 'on' : 'off'})`);
      return { result: after, entityId: id, before, after };
    });
  }

  /** Adds codes from a brand; ones already there are skipped. The codes themselves stay out of the audit log. */
  addCodes(actor: CmsActor, id: string, codes: string[]) {
    return this.audit.audited(actor, 'reward_prize.add_codes', 'reward_prize', async (m) => {
      const prize = await m.findOneBy(RewardPrize, { id });
      if (!prize) throw notFound();
      if (!prize.usesUniqueCodes) throw rule('This prize uses one code for everyone.');
      const unique = [...new Set(codes.map((code) => code.trim()).filter(Boolean))];
      const inserted = await m
        .createQueryBuilder()
        .insert()
        .into(RewardCouponCode)
        .values(unique.map((code) => ({ prizeId: id, code })))
        .orIgnore()
        .returning('id')
        .execute();
      const result = { added: (inserted.raw as unknown[]).length, skipped: codes.length - inserted.raw.length };
      return { result, entityId: id, after: result };
    });
  }

  /** Only one prize can be on, so switching one on replaces the other. The caller holds the campaign's lock. */
  private async switchOffOthers(m: EntityManager, trigger: RewardTrigger, keepId?: string): Promise<void> {
    await m.update(RewardPrize, { trigger, isActive: true, ...(keepId && { id: Not(keepId) }) }, { isActive: false });
  }

  private check(prize: RewardPrize): void {
    if (prize.kind === 'cash') {
      if (!(prize.amountPaise > 0)) throw rule('A cash prize needs an amount.');
      if (prize.sharedCode || prize.usesUniqueCodes) throw rule("A cash prize can't have a coupon code.");
    } else {
      if (prize.amountPaise) throw rule("A brand prize can't also give wallet money.");
      if (!prize.brandName) throw rule('A brand prize needs the brand name.');
      if (prize.sharedCode && prize.usesUniqueCodes) throw rule('Choose one code for everyone, or one per winner.');
    }
    if (prize.maxCards !== null && prize.maxCards < prize.issuedCount) {
      throw rule(`${prize.issuedCount} cards with this prize were already given.`);
    }
  }

  private tellOwner(m: EntityManager, actor: CmsActor, entityId: string, what: string) {
    return this.alerts.add(m, actor, {
      kind: 'rewards.changed',
      severity: 'warning',
      entityType: 'reward',
      entityId,
      summary: `${actor.email} changed rewards. ${what}`,
    });
  }
}
