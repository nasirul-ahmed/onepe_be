import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardCouponCode } from '@modules/database/entities/reward-coupon-code.entity';
import { RewardPrize } from '@modules/database/entities/reward-prize.entity';
import { ScratchCard } from '@modules/database/entities/scratch-card.entity';
import { WalletService } from '@modules/wallet/wallet.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ClientError } from '@shared/errors/client/client.error';
import { randomInt } from 'crypto';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { lockCampaign, REWARD_PROVIDER } from './reward-campaign.lock';

const CARDS_SHOWN = 100;
/** How far back the sweep looks for payments whose card was never given, for example after a crash. */
const SWEEP_DAYS = 3;
const SWEEP_BATCH = 100;
/** Older payments aren't looked at, so the sweep stays quick however long the history gets. */
const SWEEP_OLDEST_DAYS = 60;

export type ScratchTrigger = RewardTrigger.FIRST_RECHARGE | RewardTrigger.FIRST_TOPUP;

/** "Recharge" is what a user calls one; bills don't count. */
const RECHARGE_TYPES = `('MOBILE_RECHARGE', 'DTH', 'FASTAG')`;

/** Which payments count; `counts` takes the table alias, and $1 in it is the smallest amount in paise. */
const PAYMENTS: Record<
  ScratchTrigger,
  { table: string; idType: string; counts: (alias: string) => string; settledAt: string }
> = {
  [RewardTrigger.FIRST_RECHARGE]: {
    table: 'service_orders',
    idType: 'varchar',
    counts: (p) =>
      `${p}.status = 'SUCCESS' AND ${p}."serviceType" IN ${RECHARGE_TYPES} AND round(${p}.amount * 100) >= $1`,
    // Staff may settle an order days after it was made.
    settledAt: `COALESCE(p."completedAt", p."createdAt")`,
  },
  [RewardTrigger.FIRST_TOPUP]: {
    table: 'wallet_topups',
    idType: 'uuid',
    counts: (p) => `${p}.status = 'success' AND ${p}.amount >= $1`,
    // A top-up can be credited days late; its last change is close enough to that moment.
    settledAt: `p."updatedAt" AT TIME ZONE 'UTC'`,
  },
};

/**
 * Counting payments that are their user's first and have no card yet. It starts from the few payments `where` picks
 * and looks up the rest by user, so its cost doesn't grow with the tables. $2 is the trigger.
 */
const firstPayments = (trigger: ScratchTrigger, where: string) => {
  const { table, counts } = PAYMENTS[trigger];
  return `
    SELECT p.id::text AS id, p."userId" AS user_id FROM ${table} p
     WHERE ${where} AND ${counts('p')}
       AND NOT EXISTS (SELECT 1 FROM scratch_cards c WHERE c."userId" = p."userId" AND c.trigger = $2)
       AND NOT EXISTS (SELECT 1 FROM ${table} o
                        WHERE o."userId" = p."userId" AND o."createdAt" < p."createdAt" AND ${counts('o')})`;
};

export interface RevealedCard {
  id: string;
  trigger: RewardTrigger;
  createdAt: Date;
  scratchedAt: Date;
  kind: 'cash' | 'brand';
  amountPaise: number;
  title: string;
  brandName: string | null;
  brandLogoUrl: string | null;
  terms: string | null;
  redeemUrl: string | null;
  couponCode: string | null;
  validUntil: Date | null;
}
/** Before scratching, the app is not told what is inside: anyone can read an API answer. */
export type HiddenCard = Pick<RevealedCard, 'id' | 'trigger' | 'createdAt'> & { scratchedAt: null };

/**
 * Scratch cards for a user's first recharge and first top-up.
 *
 * Money rules: one card per user and trigger (unique index). The prize is chosen and its money taken from the budget
 * when the card is given, so a promised prize can always be paid. Scratching moves the card with a conditional update
 * and credits the wallet in the same transaction (key `scratch:<cardId>`), so it pays once however often it is sent.
 * Lock order: campaign, prize, card when giving; card, wallet when scratching.
 */
@Injectable()
export class ScratchCardsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly monitor: MonitoringService,
  ) {}

  /** Gives the card if this payment is the user's first that counts. Safe to call again for the same payment. */
  async giveFor(trigger: ScratchTrigger, sourceId: string): Promise<ScratchCard | null> {
    const findSource = async (m: EntityManager, minAmountPaise: number): Promise<{ user_id: string } | undefined> => {
      const query = firstPayments(trigger, `p.id = $3::${PAYMENTS[trigger].idType}`);
      const [source] = await m.query(query, [minAmountPaise, trigger, sourceId]);
      return source;
    };
    // Most payments are bills or not the first. They must not queue for the campaign's lock.
    const settings = await this.dataSource.manager.findOneBy(RewardCampaign, { trigger, isActive: true });
    if (!settings || !(await findSource(this.dataSource.manager, settings.minAmountPaise))) return null;

    const card = await this.dataSource.transaction(async (m) => {
      const campaign = await lockCampaign(m, trigger);
      if (!campaign?.isActive) return null;
      const source = await findSource(m, campaign.minAmountPaise);
      if (!source) return null;

      const prize = await this.choosePrize(m, campaign);
      if (!prize) return null; // nothing left to give: no card is better than an empty one

      await m.increment(RewardPrize, { id: prize.id }, 'issuedCount', 1);
      if (prize.amountPaise) await m.increment(RewardCampaign, { trigger }, 'spentPaise', prize.amountPaise);

      const saved = await m.save(
        m.create(ScratchCard, {
          userId: source.user_id,
          trigger,
          sourceId,
          prizeId: prize.id,
          kind: prize.kind,
          amountPaise: prize.amountPaise,
          title: prize.title,
          brandName: prize.brandName,
          brandLogoUrl: prize.brandLogoUrl,
          terms: prize.terms,
          redeemUrl: prize.redeemUrl,
          couponCode: prize.usesUniqueCodes ? null : prize.sharedCode,
          validUntil: prize.validUntil,
        }),
      );
      if (prize.usesUniqueCodes) saved.couponCode = await this.takeCode(m, prize.id, saved.id);
      return saved;
    });
    if (card) this.monitor.info(`Scratch card given for ${trigger}`, { data: { cardId: card.id, sourceId } });
    return card;
  }

  /** Gives cards for recently settled first payments that don't have one. Returns how many were given. */
  async sweep(): Promise<number> {
    let given = 0;
    for (const trigger of [RewardTrigger.FIRST_RECHARGE, RewardTrigger.FIRST_TOPUP] as const) {
      const settledLately =
        `p."createdAt" > now() - make_interval(days => ${SWEEP_OLDEST_DAYS}) AND ` +
        `${PAYMENTS[trigger].settledAt} > now() - make_interval(days => ${SWEEP_DAYS})`;
      const campaign = await this.dataSource.manager.findOneBy(RewardCampaign, { trigger, isActive: true });
      if (!campaign) continue;
      const missing: { id: string }[] = await this.dataSource.query(
        `${firstPayments(trigger, settledLately)}
          ORDER BY p."createdAt" LIMIT ${SWEEP_BATCH}`,
        [campaign.minAmountPaise, trigger],
      );
      for (const { id } of missing) {
        try {
          if (await this.giveFor(trigger, id)) given += 1;
        } catch (error) {
          // One bad payment must not keep everyone after it waiting.
          this.monitor.error('The sweep could not give a scratch card', {
            context: ScratchCardsService.name,
            error,
            data: { trigger, sourceId: id },
          });
        }
      }
    }
    return given;
  }

  async list(userId: string) {
    const cards = await this.dataSource.getRepository(ScratchCard).find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: CARDS_SHOWN,
    });
    const isCash = (card: ScratchCard) => card.scratchedAt && card.kind === 'cash';
    return {
      items: cards.map((card) => this.view(card)),
      toScratch: cards.filter((card) => !card.scratchedAt).length,
      wonPaise: cards.filter(isCash).reduce((sum, card) => sum + card.amountPaise, 0),
    };
  }

  /** Opens the card and pays its cash. Repeats get the same answer and pay nothing. */
  async scratch(userId: string, cardId: string): Promise<RevealedCard> {
    const card = await this.dataSource.transaction(async (m) => {
      const moved = await m.update(
        ScratchCard,
        { id: cardId, userId, scratchedAt: IsNull() },
        { scratchedAt: new Date() },
      );
      const current = await m.findOneBy(ScratchCard, { id: cardId, userId });
      if (!current) {
        throw new ClientError({
          context: ScratchCardsService.name,
          code: ErrorCodes.REWARD_NOT_FOUND,
          httpCode: HttpStatus.NOT_FOUND,
          public: { message: "This reward doesn't exist." },
        });
      }
      if (moved.affected && current.kind === 'cash') {
        await this.walletService.creditWallet(
          {
            userId,
            amount: current.amountPaise,
            description: 'Scratch card reward',
            reference: `RWD_${cardId}`,
            idempotencyKey: `scratch:${cardId}`,
            metadata: { provider: REWARD_PROVIDER, trigger: current.trigger, cardId },
          },
          m,
        );
      }
      return current;
    });
    return this.view(card) as RevealedCard;
  }

  /** Chance by weight, among prizes that can still be given in full. */
  private async choosePrize(m: EntityManager, campaign: RewardCampaign): Promise<RewardPrize | null> {
    const prizes = await m
      .createQueryBuilder(RewardPrize, 'p')
      .where('p.trigger = :trigger AND p.isActive', { trigger: campaign.trigger })
      .andWhere('(p.maxCards IS NULL OR p.issuedCount < p.maxCards)')
      .andWhere('(p.validUntil IS NULL OR p.validUntil > now())')
      .andWhere('p.amountPaise <= :left', { left: campaign.budgetPaise - campaign.spentPaise })
      .andWhere(
        `(NOT p.usesUniqueCodes OR EXISTS (SELECT 1 FROM reward_coupon_codes c WHERE c."prizeId" = p.id AND c."cardId" IS NULL))`,
      )
      .orderBy('p.id')
      .setLock('pessimistic_write')
      .getMany();
    if (!prizes.length) return null;

    let ticket = randomInt(prizes.reduce((sum, p) => sum + p.weight, 0));
    return prizes.find((p) => (ticket -= p.weight) < 0) ?? prizes[0];
  }

  /** Safe without its own lock: codes are only taken under the campaign lock. */
  private async takeCode(m: EntityManager, prizeId: string, cardId: string): Promise<string> {
    const code = await m.findOneOrFail(RewardCouponCode, {
      where: { prizeId, cardId: IsNull() },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    await m.update(RewardCouponCode, { id: code.id }, { cardId });
    await m.update(ScratchCard, { id: cardId }, { couponCode: code.code });
    return code.code;
  }

  private view(card: ScratchCard): RevealedCard | HiddenCard {
    const { id, trigger, createdAt, scratchedAt } = card;
    if (!scratchedAt) return { id, trigger, createdAt, scratchedAt: null };
    const { kind, amountPaise, title, brandName, brandLogoUrl, terms, redeemUrl, couponCode, validUntil } = card;
    return {
      id,
      trigger,
      createdAt,
      scratchedAt,
      kind,
      amountPaise,
      title,
      brandName,
      brandLogoUrl,
      terms,
      redeemUrl,
      couponCode,
      validUntil,
    };
  }
}
