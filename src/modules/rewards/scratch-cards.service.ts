import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardCouponCode } from '@modules/database/entities/reward-coupon-code.entity';
import { RewardPrize } from '@modules/database/entities/reward-prize.entity';
import { ScratchCard, UNOPENED_CARD } from '@modules/database/entities/scratch-card.entity';
import { RewardAccountEmpty, RewardAccountService } from '@modules/reward-account/reward-account.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ClientError } from '@shared/errors/client/client.error';
import { DAY_MS } from '@shared/helpers/india-time';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { lockCampaign } from './reward-campaign.lock';
import { phoneHasEarned, rememberPhones } from './reward-phones';

/** How long a card can be scratched after it is given. */
export const CARD_DAYS = 45;
const CARDS_SHOWN = 100;
const EXPIRE_BATCH = 500;
/** How far back the sweep looks for payments whose card was never given, for example after a crash. */
const SWEEP_DAYS = 3;
const SWEEP_BATCH = 100;
/** People who can't get a card right now stay in the list; the sweep looks past them, but not without end. */
const SWEEP_MAX_SKIPPED = 1_000;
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
 * and looks up the rest by user, so its cost doesn't grow with the tables. A phone that already earned this reward
 * gets no second card. $2 is the trigger.
 */
const firstPayments = (trigger: ScratchTrigger, where: string) => {
  const { table, counts } = PAYMENTS[trigger];
  return `
    SELECT p.id::text AS id, p."userId" AS user_id FROM ${table} p
     WHERE ${where} AND ${counts('p')}
       AND NOT EXISTS (SELECT 1 FROM scratch_cards c WHERE c."userId" = p."userId" AND c.trigger = $2)
       AND NOT ${phoneHasEarned('p."userId"', '$2')}
       AND NOT EXISTS (SELECT 1 FROM ${table} o
                        WHERE o."userId" = p."userId" AND o."createdAt" < p."createdAt" AND ${counts('o')})`;
};

/** What the app shows of any card. Everyone gets the same prize, so it isn't a secret. */
export interface CardFace {
  id: string;
  trigger: RewardTrigger;
  status: 'ready' | 'opened' | 'expired' | 'refused';
  createdAt: Date;
  /** Can be scratched before this moment. */
  expiresAt: Date;
  scratchedAt: Date | null;
  kind: 'cash' | 'brand';
  amountPaise: number;
  title: string;
  brandName: string | null;
  brandLogoUrl: string | null;
}
/** Only after scratching: a coupon code must not leave the server with a card that may still expire. */
export interface RevealedCard extends CardFace {
  terms: string | null;
  redeemUrl: string | null;
  couponCode: string | null;
  validUntil: Date | null;
}

/**
 * Scratch cards for a user's first recharge and first top-up.
 *
 * Money rules: one card per user and trigger (unique index). When the card is given its prize is taken from the budget
 * and set aside in the rewards account, so a promised prize can always be paid. After that a card ends once: scratched
 * (paid in the same transaction, key `scratch:<cardId>`) or closed (expired or refused, and the money goes back). Both
 * use a conditional update of the same row, so only one can win.
 * Lock order: campaign, wallet, prize, card, rewards account when giving; card, wallet, rewards account when
 * scratching; campaign, card, prize, rewards account when closing.
 */
@Injectable()
export class ScratchCardsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly account: RewardAccountService,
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

    const give = async (m: EntityManager) => {
      const campaign = await lockCampaign(m, trigger);
      if (!campaign?.isActive) return null;
      const source = await findSource(m, campaign.minAmountPaise);
      if (!source) return null;

      const prize = await this.prizeFor(m, campaign, source.user_id);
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
          // A coupon that ends sooner must not be found dead inside a card that is still open.
          expiresAt: new Date(Math.min(Date.now() + CARD_DAYS * DAY_MS, prize.validUntil?.getTime() ?? Infinity)),
        }),
      );
      await rememberPhones(m, source.user_id, trigger);
      if (prize.usesUniqueCodes) saved.couponCode = await this.takeCode(m, prize.id, saved.id);
      if (prize.amountPaise) await this.account.reserve(m, prize.amountPaise);
      return saved;
    };
    const card = await this.dataSource.transaction(give).catch((error) => {
      // Another reward took the last money just now. The sweep tries again.
      if (error instanceof RewardAccountEmpty) return null;
      throw error;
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
      let skipped = 0;
      let found: number;
      do {
        const missing: { id: string }[] = await this.dataSource.query(
          `${firstPayments(trigger, settledLately)}
            ORDER BY p."createdAt", p.id LIMIT ${SWEEP_BATCH} OFFSET ${skipped}`,
          [campaign.minAmountPaise, trigger],
        );
        found = missing.length;
        for (const { id } of missing) {
          if (await this.tryToGive(trigger, id)) given += 1;
          else skipped += 1;
        }
      } while (found === SWEEP_BATCH && skipped < SWEEP_MAX_SKIPPED);
    }
    return given;
  }

  /** One bad payment must not keep everyone after it waiting. */
  private async tryToGive(trigger: ScratchTrigger, sourceId: string): Promise<boolean> {
    try {
      return !!(await this.giveFor(trigger, sourceId));
    } catch (error) {
      this.monitor.error('The sweep could not give a scratch card', {
        context: ScratchCardsService.name,
        error,
        data: { trigger, sourceId },
      });
      return false;
    }
  }

  async list(userId: string) {
    const cards = await this.dataSource.getRepository(ScratchCard).find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: CARDS_SHOWN,
    });
    const items = cards.map((card) => this.view(card));
    return {
      items,
      toScratch: items.filter((card) => card.status === 'ready').length,
      wonPaise: items.reduce((sum, card) => sum + (card.status === 'opened' ? card.amountPaise : 0), 0),
      rules: { cardDays: CARD_DAYS, yearlyLimitPaise: await this.account.yearlyLimitPaise() },
    };
  }

  /** Opens the card and pays its cash. Repeats get the same answer and pay nothing. */
  async scratch(userId: string, cardId: string): Promise<RevealedCard> {
    const card = await this.dataSource.transaction(async (m) => {
      const [opened] = await m.query(
        `UPDATE scratch_cards SET "scratchedAt" = now()
          WHERE id = $1 AND "userId" = $2 AND ${UNOPENED_CARD} AND "expiresAt" > now() RETURNING id`,
        [cardId, userId],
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
      if (!current.scratchedAt) {
        throw new ClientError({
          context: ScratchCardsService.name,
          code: ErrorCodes.REWARD_EXPIRED,
          httpCode: HttpStatus.CONFLICT,
          public: {
            message:
              current.closedReason === 'refused' ? 'This card is no longer available.' : 'This card has expired.',
          },
        });
      }
      if (opened.length && current.kind === 'cash') {
        await this.account.pay(m, {
          kind: 'scratch_card',
          sourceId: cardId,
          userId,
          amountPaise: current.amountPaise,
          trigger: current.trigger,
          isReserved: true,
        });
      }
      return current;
    });
    return this.view(card) as RevealedCard;
  }

  /** Closes cards that weren't scratched in time and returns their money. Returns how many. */
  async expireOld(): Promise<number> {
    let closed = 0;
    for (const trigger of [RewardTrigger.FIRST_RECHARGE, RewardTrigger.FIRST_TOPUP] as const) {
      let batch: number;
      do {
        batch = await this.dataSource.transaction(async (m) => {
          await lockCampaign(m, trigger);
          const old: { id: string }[] = await m.query(
            `SELECT id FROM scratch_cards WHERE trigger = $1 AND ${UNOPENED_CARD} AND "expiresAt" <= now()
              ORDER BY "expiresAt" LIMIT ${EXPIRE_BATCH}`,
            [trigger],
          );
          return this.close(
            m,
            trigger,
            old.map(({ id }) => id),
            'expired',
          );
        });
        closed += batch;
      } while (batch > 0);
    }
    return closed;
  }

  /**
   * Ends cards without paying them: the money goes back to the rewards account and the budget, and an unseen coupon
   * code can be won by someone else. Cards scratched a moment ago are left alone. The caller holds the campaign's lock.
   */
  async close(
    m: EntityManager,
    trigger: RewardTrigger,
    cardIds: string[],
    reason: 'expired' | 'refused',
    note: string | null = null,
  ): Promise<number> {
    if (!cardIds.length) return 0;
    const [cards]: [{ id: string; prizeId: string; amountPaise: number }[], number] = await m.query(
      `UPDATE scratch_cards SET "closedAt" = now(), "closedReason" = $2, note = $3, "couponCode" = NULL
        WHERE id = ANY($1::uuid[]) AND ${UNOPENED_CARD} RETURNING id, "prizeId", "amountPaise"`,
      [cardIds, reason, note],
    );
    if (!cards.length) return 0;
    await m.query(`UPDATE reward_coupon_codes SET "cardId" = NULL WHERE "cardId" = ANY($1::uuid[])`, [
      cards.map((card) => card.id),
    ]);
    await m.query(
      `UPDATE reward_prizes p SET "issuedCount" = p."issuedCount" - closed.n
         FROM (SELECT id, count(*)::int AS n FROM unnest($1::uuid[]) AS id GROUP BY id) closed WHERE p.id = closed.id`,
      [cards.map((card) => card.prizeId)],
    );
    const paise = cards.reduce((sum, card) => sum + card.amountPaise, 0);
    if (paise) {
      await m.decrement(RewardCampaign, { trigger }, 'spentPaise', paise);
      await this.account.release(m, paise);
    }
    return cards.length;
  }

  /** The prize that is switched on, if it can be given in full: to this user, from the budget and from the account. */
  private async prizeFor(m: EntityManager, campaign: RewardCampaign, userId: string): Promise<RewardPrize | null> {
    const left = Math.min(
      campaign.budgetPaise - campaign.spentPaise,
      await this.account.freePaise(m),
      await this.account.roomThisYear(m, userId),
    );
    return m
      .createQueryBuilder(RewardPrize, 'p')
      .where('p.trigger = :trigger AND p.isActive', { trigger: campaign.trigger })
      .andWhere('(p.maxCards IS NULL OR p.issuedCount < p.maxCards)')
      .andWhere('(p.validUntil IS NULL OR p.validUntil > now())')
      .andWhere('(p.amountPaise = 0 OR p.amountPaise <= :left)', { left })
      .andWhere(
        `(NOT p.usesUniqueCodes OR EXISTS (SELECT 1 FROM reward_coupon_codes c WHERE c."prizeId" = p.id AND c."cardId" IS NULL))`,
      )
      .setLock('pessimistic_write')
      .getOne();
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

  private view(card: ScratchCard): CardFace | RevealedCard {
    const { id, trigger, createdAt, expiresAt, scratchedAt, closedReason } = card;
    const { kind, amountPaise, title, brandName, brandLogoUrl } = card;
    const unopened = closedReason ?? (expiresAt.getTime() > Date.now() ? 'ready' : 'expired');
    const face: CardFace = {
      id,
      trigger,
      status: scratchedAt ? 'opened' : unopened,
      createdAt,
      expiresAt,
      scratchedAt,
      kind,
      amountPaise,
      title,
      brandName,
      brandLogoUrl,
    };
    if (!scratchedAt) return face;
    const { terms, redeemUrl, couponCode, validUntil } = card;
    return { ...face, terms, redeemUrl, couponCode, validUntil };
  }
}
