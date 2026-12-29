import { badFilter, isoText, istDayEndUtc, istDayStartUtc, toNumber } from '@modules/back-office/back-office-sql';
import { daysBetween } from '@modules/back-office/metrics.service';
import { cmsError } from '@modules/cms/cms-errors';
import { NotPaidReason, ReferralStatus } from '@modules/database/entities/referral.entity';
import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { UNOPENED_CARD } from '@modules/database/entities/scratch-card.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { financialYearStart } from '@shared/helpers/india-time';
import { DataSource } from 'typeorm';
import { CardFace } from './scratch-cards.service';

export interface RewardReportFilters {
  /** India days, both included. */
  from: string;
  to: string;
  trigger?: RewardTrigger;
}

interface Amount {
  count: number;
  paise: number;
}

export interface RewardReport {
  from: string;
  to: string;
  paid: Amount & { users: number };
  byTrigger: (Amount & { trigger: RewardTrigger; users: number })[];
  /** Unopened cards and unpaid invites right now, whenever they were given. */
  waitingNow: { cards: Amount; invites: Amount };
  /** Cards that ended unopened in these days. */
  expired: Amount;
  refused: Amount;
  newCustomers: number;
  /** All rewards paid ÷ new customers; null without any. */
  costPerNewCustomerPaise: number | null;
  paymentsPaise: number;
  /** Rewards paid as a percentage of successful payments, two decimals; null without payments. */
  shareOfPayments: number | null;
  topUsers: (Amount & { userId: string; phone: string | null })[];
}

export interface PaidReward {
  paidAt: string;
  trigger: RewardTrigger;
  userId: string;
  phone: string | null;
  amountPaise: number;
  reference: string;
}

export interface CustomerReward {
  id: string;
  type: 'card' | 'invite';
  trigger: RewardTrigger;
  title: string;
  amountPaise: number;
  status: ReferralStatus | CardFace['status'];
  reason: NotPaidReason | null;
  note: string | null;
  createdAt: string;
  /** The last moment to scratch the card, or for the friend to pay. */
  expiresAt: string;
  /** Opened, paid or ended. */
  settledAt: string | null;
}

export interface CustomerRewards {
  everPaise: number;
  thisYearPaise: number;
  unopenedPaise: number;
  yearlyLimitPaise: number;
  items: CustomerReward[];
}

const MAX_DAYS = 366;
const TOP_USERS = 10;
const CUSTOMER_REWARDS_SHOWN = 50;

/** SQL: rewards paid from $1 up to $2 (UTC text), of type $3 or all. */
const PAID = `
  SELECT e.id, e."createdAt", e."userId", -e."amountPaise" AS paise, e."transactionId",
         COALESCE(c.trigger, '${RewardTrigger.INVITE}') AS trigger
    FROM reward_account_entries e
    LEFT JOIN scratch_cards c ON c.id = CASE WHEN e.kind = 'scratch_card' THEN e."sourceId"::uuid END
   WHERE e.kind IN ('scratch_card', 'invite')
     AND e."createdAt" >= ($1::timestamp AT TIME ZONE 'UTC') AND e."createdAt" < ($2::timestamp AT TIME ZONE 'UTC')
     AND ($3::varchar IS NULL OR COALESCE(c.trigger, '${RewardTrigger.INVITE}') = $3)`;

/** What was given away, to whom, and what it brought. Reads only. */
@Injectable()
export class RewardReportsService {
  constructor(private readonly dataSource: DataSource) {}

  async report({ from, to, trigger }: RewardReportFilters): Promise<RewardReport> {
    const range = this.range(from, to);
    const type = trigger ?? null;
    const [byTrigger, [people], [waiting], ended, [activity], topUsers] = await Promise.all([
      this.dataSource.query(
        `SELECT trigger, count(*) AS count, count(DISTINCT "userId") AS users, sum(paise) AS paise
           FROM (${PAID}) p GROUP BY trigger ORDER BY sum(paise) DESC`,
        [...range, type],
      ),
      this.dataSource.query(`SELECT count(DISTINCT "userId") AS users FROM (${PAID}) p`, [...range, type]),
      this.dataSource.query(
        `SELECT c.count AS cards, c.paise AS card_paise, i.count AS invites, i.paise AS invite_paise
           FROM (SELECT count(*), COALESCE(sum("amountPaise"), 0) AS paise FROM scratch_cards
                  WHERE ${UNOPENED_CARD} AND ($1::varchar IS NULL OR trigger = $1)) c,
                (SELECT count(*), COALESCE(sum("offeredPaise"), 0) AS paise FROM referrals
                  WHERE status IN ('waiting', 'earned') AND COALESCE($1, 'INVITE') = 'INVITE') i`,
        [type],
      ),
      this.dataSource.query(
        `SELECT "closedReason" AS reason, count(*) AS count, sum("amountPaise") AS paise FROM scratch_cards
          WHERE "closedAt" >= ($1::timestamp AT TIME ZONE 'UTC') AND "closedAt" < ($2::timestamp AT TIME ZONE 'UTC')
            AND ($3::varchar IS NULL OR trigger = $3) GROUP BY 1`,
        [...range, type],
      ),
      this.dataSource.query(
        `SELECT (SELECT count(*) FROM users WHERE "createdAt" >= $1::timestamp AND "createdAt" < $2::timestamp) AS joined,
                (SELECT COALESCE(sum(round(amount * 100)), 0) FROM service_orders
                  WHERE status = 'SUCCESS' AND "createdAt" >= ($1::timestamp AT TIME ZONE 'UTC')
                    AND "createdAt" < ($2::timestamp AT TIME ZONE 'UTC')) AS payments`,
        range,
      ),
      this.dataSource.query(
        `SELECT p."userId", u.phone, count(*) AS count, sum(p.paise) AS paise
           FROM (${PAID}) p JOIN users u ON u.id = p."userId"
          GROUP BY 1, 2 ORDER BY sum(p.paise) DESC, p."userId" LIMIT ${TOP_USERS}`,
        [...range, type],
      ),
    ]);

    const amount = (row?: { count: unknown; paise: unknown }): Amount => ({
      count: toNumber(row?.count),
      paise: toNumber(row?.paise),
    });
    const endedAs = (reason: string) => amount(ended.find((row: { reason: string }) => row.reason === reason));
    const types: RewardReport['byTrigger'] = byTrigger.map((row: Record<string, unknown>) => ({
      ...amount(row as never),
      trigger: row.trigger as RewardTrigger,
      users: toNumber(row.users),
    }));
    const paidPaise = types.reduce((sum, row) => sum + row.paise, 0);
    const newCustomers = toNumber(activity.joined);
    const paymentsPaise = toNumber(activity.payments);
    return {
      from,
      to,
      paid: { count: types.reduce((sum, row) => sum + row.count, 0), paise: paidPaise, users: toNumber(people.users) },
      byTrigger: types,
      waitingNow: {
        cards: amount({ count: waiting.cards, paise: waiting.card_paise }),
        invites: amount({ count: waiting.invites, paise: waiting.invite_paise }),
      },
      expired: endedAs('expired'),
      refused: endedAs('refused'),
      newCustomers,
      costPerNewCustomerPaise: newCustomers ? Math.round(paidPaise / newCustomers) : null,
      paymentsPaise,
      shareOfPayments: paymentsPaise ? Math.round((paidPaise * 10_000) / paymentsPaise) / 100 : null,
      topUsers: topUsers.map((row: Record<string, unknown>) => ({
        ...amount(row as never),
        userId: row.userId as string,
        phone: row.phone as string | null,
      })),
    };
  }

  /** Every reward paid in these days, newest first. */
  async paidRewards({ from, to, trigger }: RewardReportFilters, cap: number) {
    const rows: Record<string, unknown>[] = await this.dataSource.query(
      `SELECT ${isoText('p."createdAt"', false)} AS "paidAt", p.trigger, p."userId", u.phone,
              p.paise AS "amountPaise", t.reference
         FROM (${PAID}) p JOIN users u ON u.id = p."userId" JOIN transactions t ON t.id = p."transactionId"
        ORDER BY p.id DESC LIMIT ${cap + 1}`,
      [...this.range(from, to), trigger ?? null],
    );
    const items = rows.slice(0, cap).map((row) => ({ ...row, amountPaise: toNumber(row.amountPaise) }) as PaidReward);
    return { items, isTruncated: rows.length > cap };
  }

  async ofCustomer(userId: string): Promise<CustomerRewards> {
    const [[totals], items] = await Promise.all([
      this.dataSource.query(
        `SELECT a."yearlyLimitPaise", c.unopened, COALESCE(e.ever, 0) AS ever, COALESCE(e.this_year, 0) AS this_year
           FROM users u, reward_account a,
                (SELECT -sum("amountPaise") AS ever,
                        -sum("amountPaise") FILTER (WHERE "createdAt" >= ${financialYearStart()}) AS this_year
                   FROM reward_account_entries WHERE "userId" = $1) e,
                (SELECT COALESCE(sum("amountPaise"), 0) AS unopened FROM scratch_cards
                  WHERE "userId" = $1 AND ${UNOPENED_CARD}) c
          WHERE u.id = $1`,
        [userId],
      ),
      this.dataSource.query(
        `SELECT id, type, trigger, title, "amountPaise", status, reason, note,
                ${isoText('"createdAt"', false)} AS "createdAt", ${isoText('"expiresAt"', false)} AS "expiresAt",
                ${isoText('"settledAt"', false)} AS "settledAt"
           FROM (SELECT id, 'card' AS type, trigger, title, "amountPaise",
                        CASE WHEN "scratchedAt" IS NOT NULL THEN 'opened' WHEN "closedAt" IS NOT NULL THEN "closedReason"
                             WHEN "expiresAt" <= now() THEN 'expired' ELSE 'ready' END AS status,
                        NULL AS reason, note, "createdAt", "expiresAt", COALESCE("scratchedAt", "closedAt") AS "settledAt"
                   FROM scratch_cards WHERE "userId" = $1
                 UNION ALL
                 SELECT r.id, 'invite', '${RewardTrigger.INVITE}', 'Invited ' || COALESCE(f.phone, 'a new user'),
                        r."offeredPaise", r.status, r."closedReason", r.note, r."createdAt", r."expiresAt", r."closedAt"
                   FROM referrals r JOIN users f ON f.id = r."inviteeId" WHERE r."inviterId" = $1) rewards
          ORDER BY rewards."createdAt" DESC, id LIMIT ${CUSTOMER_REWARDS_SHOWN}`,
        [userId],
      ),
    ]);
    if (!totals) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND);
    return {
      everPaise: toNumber(totals.ever),
      thisYearPaise: toNumber(totals.this_year),
      unopenedPaise: toNumber(totals.unopened),
      yearlyLimitPaise: toNumber(totals.yearlyLimitPaise),
      items,
    };
  }

  private range(from: string, to: string): [string, string] {
    const bounds: [string, string] = [istDayStartUtc(from), istDayEndUtc(to)];
    const days = daysBetween(from, to).length;
    if (days < 1) throw badFilter('The start date must not be after the end date.');
    if (days > MAX_DAYS) throw badFilter(`Ask for at most ${MAX_DAYS} days at a time.`);
    return bounds;
  }
}
