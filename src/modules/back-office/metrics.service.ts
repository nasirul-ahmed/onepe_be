import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { badFilter, istDayEndUtc, istDayStartUtc, rupeesColumnToPaise, toNumber } from './back-office-sql';

/**
 * Back office BO2 (docs/plan-cms-back-office-lean.md): read-only money figures per IST calendar day.
 *
 * A record belongs to the IST day it was created on; its status is what it is now (for a frozen past day, what it was
 * when the snapshot was taken). Success rate = successful ÷ finished attempts, so pending attempts don't drag it down
 * and a refunded top-up counts as not successful. All amounts are integer paise; recharge rupees are converted in SQL.
 */

export interface TopupFigures {
  count: number;
  success: number;
  /** Failed or expired. */
  failed: number;
  refunded: number;
  pending: number;
  successPaise: number;
  /** Percent with one decimal, or null when nothing has finished. */
  successRate: number | null;
}

export interface RechargeFigures {
  count: number;
  success: number;
  failed: number;
  /** Initiated, processing or pending. */
  pending: number;
  successPaise: number;
  successRate: number | null;
}

export interface DayFigures {
  date: string;
  topups: TopupFigures;
  recharges: RechargeFigures;
  flaggedTopups: number;
  newUsers: number;
  activeUsers: number;
}

export interface Split {
  key: string;
  count: number;
  successCount: number;
  successPaise: number;
}

export interface Owed {
  balancePaise: number;
  heldPaise: number;
  /** Balance minus held: what customers can spend right now. */
  availablePaise: number;
}

export interface PendingNow {
  recharges: { under15m: number; under1h: number; under24h: number; older: number };
  rechargesOverHour: number;
  topups: number;
  topupsOverHour: number;
  /** Top-ups flagged for review that nobody has marked reviewed yet (BO3.5). */
  flaggedWaiting: number;
}

/** Longest range one request may ask for: keeps the grouped scans bounded. */
export const MAX_RANGE_DAYS = 120;

const DAY_MS = 24 * 60 * 60 * 1000;

/** IST day key of a column; `naive` columns hold UTC without a zone. */
const istDay = (column: string, naive: boolean) =>
  `to_char(${naive ? `(${column} AT TIME ZONE 'UTC')` : column} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;

export const rate = (success: number, finished: number): number | null =>
  finished > 0 ? Math.round((success * 1000) / finished) / 10 : null;

/** Every IST day from `from` to `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const days: string[] = [];
  for (let t = start; t <= end; t += DAY_MS) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}

/** `day` shifted by `delta` calendar days. */
export function addDays(day: string, delta: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);
}

export function emptyDay(date: string): DayFigures {
  return {
    date,
    topups: { count: 0, success: 0, failed: 0, refunded: 0, pending: 0, successPaise: 0, successRate: null },
    recharges: { count: 0, success: 0, failed: 0, pending: 0, successPaise: 0, successRate: null },
    flaggedTopups: 0,
    newUsers: 0,
    activeUsers: 0,
  };
}

@Injectable()
export class MetricsService {
  constructor(private readonly dataSource: DataSource) {}

  /** Figures for every IST day in `[from, to]`, days without activity included as zeros. */
  async figuresByDay(from: string, to: string): Promise<DayFigures[]> {
    const { start, end } = this.range(from, to);
    const days = new Map(daysBetween(from, to).map((d) => [d, emptyDay(d)]));

    const [topups, recharges, users, active] = await Promise.all([
      this.dataSource.query(
        `SELECT ${istDay('t."createdAt"', true)} AS day,
                count(*)::int AS count,
                count(*) FILTER (WHERE t.status = 'success')::int AS success,
                count(*) FILTER (WHERE t.status IN ('failed', 'expired'))::int AS failed,
                count(*) FILTER (WHERE t.status = 'refunded')::int AS refunded,
                count(*) FILTER (WHERE t.status = 'pending')::int AS pending,
                COALESCE(sum(t.amount) FILTER (WHERE t.status = 'success'), 0)::bigint AS success_paise,
                count(*) FILTER (WHERE t."reviewReason" IS NOT NULL)::int AS flagged
           FROM wallet_topups t
          WHERE t."createdAt" >= $1::timestamp AND t."createdAt" < $2::timestamp
          GROUP BY 1`,
        [start, end],
      ),
      this.dataSource.query(
        `SELECT ${istDay('o."createdAt"', false)} AS day,
                count(*)::int AS count,
                count(*) FILTER (WHERE o.status = 'SUCCESS')::int AS success,
                count(*) FILTER (WHERE o.status = 'FAILED')::int AS failed,
                count(*) FILTER (WHERE o.status IN ('INITIATED', 'PROCESSING', 'PENDING'))::int AS pending,
                COALESCE(sum(${rupeesColumnToPaise('o.amount')}) FILTER (WHERE o.status = 'SUCCESS'), 0)::bigint
                  AS success_paise
           FROM service_orders o
          WHERE o."createdAt" >= ($1::timestamp AT TIME ZONE 'UTC') AND o."createdAt" < ($2::timestamp AT TIME ZONE 'UTC')
          GROUP BY 1`,
        [start, end],
      ),
      this.dataSource.query(
        `SELECT ${istDay('u."createdAt"', true)} AS day, count(*)::int AS count
           FROM users u
          WHERE u."createdAt" >= $1::timestamp AND u."createdAt" < $2::timestamp
          GROUP BY 1`,
        [start, end],
      ),
      this.dataSource.query(
        `SELECT ${istDay('l."createdAt"', true)} AS day, count(DISTINCT w."userId")::int AS count
           FROM wallet_ledger l
           JOIN wallets w ON w.id = l."walletId"
          WHERE l."createdAt" >= $1::timestamp AND l."createdAt" < $2::timestamp
          GROUP BY 1`,
        [start, end],
      ),
    ]);

    for (const row of topups) {
      const day = days.get(row.day);
      if (!day) continue;
      const t = day.topups;
      t.count = row.count;
      t.success = row.success;
      t.failed = row.failed;
      t.refunded = row.refunded;
      t.pending = row.pending;
      t.successPaise = toNumber(row.success_paise);
      t.successRate = rate(t.success, t.success + t.failed + t.refunded);
      day.flaggedTopups = row.flagged;
    }
    for (const row of recharges) {
      const day = days.get(row.day);
      if (!day) continue;
      const r = day.recharges;
      r.count = row.count;
      r.success = row.success;
      r.failed = row.failed;
      r.pending = row.pending;
      r.successPaise = toNumber(row.success_paise);
      r.successRate = rate(r.success, r.success + r.failed);
    }
    for (const row of users) {
      const day = days.get(row.day);
      if (day) day.newUsers = row.count;
    }
    for (const row of active) {
      const day = days.get(row.day);
      if (day) day.activeUsers = row.count;
    }
    return [...days.values()];
  }

  async figuresForDay(day: string): Promise<DayFigures> {
    return (await this.figuresByDay(day, day))[0];
  }

  /**
   * BO4: top-up money credited to wallets, per gateway and IST day of the credit, from the start of `fromDay` up to
   * `untilUtc` (UTC text, inclusive). Goes by the wallet credit (ledger `load:` entry), not by when the top-up was
   * created: that is when the money entered "owed to users". `wallet_ledger.createdAt` is naive UTC (I3).
   */
  async topupCreditsByGatewayAndDay(
    fromDay: string,
    untilUtc: string,
    m: EntityManager | DataSource = this.dataSource,
  ): Promise<{ gateway: string; date: string; paise: number; count: number }[]> {
    const rows: Record<string, unknown>[] = await m.query(
      `SELECT t.gateway::text AS gateway, ${istDay('l."createdAt"', true)} AS date,
              COALESCE(sum(l.amount), 0)::bigint AS paise, count(*)::int AS count
         FROM wallet_ledger l
         JOIN wallet_topups t ON t.id::text = l."referenceId"
        WHERE l.type = 'credit' AND l."idempotencyKey" LIKE 'load:%'
          AND l."createdAt" >= $1::timestamp AND l."createdAt" <= $2::timestamp
        GROUP BY 1, 2`,
      [istDayStartUtc(fromDay), untilUtc],
    );
    return rows.map((r) => ({
      gateway: String(r.gateway),
      date: String(r.date),
      paise: toNumber(r.paise),
      count: toNumber(r.count),
    }));
  }

  /** Top-ups by gateway and recharges by operator over `[from, to]`, largest successful amount first. */
  async splits(from: string, to: string): Promise<{ gateways: Split[]; operators: Split[] }> {
    const { start, end } = this.range(from, to);
    const [gateways, operators] = await Promise.all([
      this.dataSource.query(
        `SELECT t.gateway::text AS key, count(*)::int AS count,
                count(*) FILTER (WHERE t.status = 'success')::int AS success_count,
                COALESCE(sum(t.amount) FILTER (WHERE t.status = 'success'), 0)::bigint AS success_paise
           FROM wallet_topups t
          WHERE t."createdAt" >= $1::timestamp AND t."createdAt" < $2::timestamp
          GROUP BY 1 ORDER BY success_paise DESC, key`,
        [start, end],
      ),
      this.dataSource.query(
        `SELECT COALESCE(o.metadata->>'operatorId', 'unknown') AS key, count(*)::int AS count,
                count(*) FILTER (WHERE o.status = 'SUCCESS')::int AS success_count,
                COALESCE(sum(${rupeesColumnToPaise('o.amount')}) FILTER (WHERE o.status = 'SUCCESS'), 0)::bigint
                  AS success_paise
           FROM service_orders o
          WHERE o."createdAt" >= ($1::timestamp AT TIME ZONE 'UTC') AND o."createdAt" < ($2::timestamp AT TIME ZONE 'UTC')
          GROUP BY 1 ORDER BY success_paise DESC, key`,
        [start, end],
      ),
    ]);
    const toSplit = (row: Record<string, unknown>): Split => ({
      key: String(row.key),
      count: toNumber(row.count),
      successCount: toNumber(row.success_count),
      successPaise: toNumber(row.success_paise),
    });
    return { gateways: gateways.map(toSplit), operators: operators.map(toSplit) };
  }

  /** Reward money given to users in `[from, to]`. Its entries never change, so past days need no snapshot. */
  async rewardsPaid(from: string, to: string): Promise<number> {
    const { start, end } = this.range(from, to);
    const [{ paise }] = await this.dataSource.query(
      `SELECT COALESCE(-sum("amountPaise"), 0) AS paise FROM reward_account_entries
        WHERE kind IN ('scratch_card', 'invite')
          AND "createdAt" >= ($1::timestamp AT TIME ZONE 'UTC') AND "createdAt" < ($2::timestamp AT TIME ZONE 'UTC')`,
      [start, end],
    );
    return toNumber(paise);
  }

  /** What OnePe owes its customers right now: the sum over every wallet. */
  async owedNow(): Promise<Owed> {
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(sum(balance), 0)::bigint AS balance, COALESCE(sum("heldBalance"), 0)::bigint AS held
         FROM wallets`,
    );
    const balancePaise = toNumber(row.balance);
    const heldPaise = toNumber(row.held);
    return { balancePaise, heldPaise, availablePaise: balancePaise - heldPaise };
  }

  /**
   * What the bank had to hold when `day` ended, counted soon after: users' balances and the rewards account. One
   * statement, so a reward paid at this moment is on one side or the other, never on both. Money staff added or took
   * out since the day ended isn't in that day's closing balance, so it is left out here too.
   */
  async bankMustHold(day: string): Promise<{ balancePaise: number; heldPaise: number; rewardAccountPaise: number }> {
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(sum(balance), 0)::bigint AS balance, COALESCE(sum("heldBalance"), 0)::bigint AS held,
              (SELECT "balancePaise" FROM reward_account) -
                (SELECT COALESCE(sum("amountPaise"), 0) FROM reward_account_entries
                  WHERE kind IN ('funding', 'withdrawal') AND "createdAt" >= ($1::timestamp AT TIME ZONE 'UTC')) AS rewards
         FROM wallets`,
      [istDayEndUtc(day)],
    );
    return {
      balancePaise: toNumber(row.balance),
      heldPaise: toNumber(row.held),
      rewardAccountPaise: toNumber(row.rewards),
    };
  }

  /** Work waiting on someone right now, by age. Times are compared in the database, never in Node (I3). */
  async pendingNow(): Promise<PendingNow> {
    const [[recharges], [topups]] = await Promise.all([
      this.dataSource.query(
        `SELECT count(*) FILTER (WHERE o."createdAt" >= now() - interval '15 minutes')::int AS under15m,
                count(*) FILTER (WHERE o."createdAt" < now() - interval '15 minutes'
                                   AND o."createdAt" >= now() - interval '1 hour')::int AS under1h,
                count(*) FILTER (WHERE o."createdAt" < now() - interval '1 hour'
                                   AND o."createdAt" >= now() - interval '24 hours')::int AS under24h,
                count(*) FILTER (WHERE o."createdAt" < now() - interval '24 hours')::int AS older
           FROM service_orders o
          WHERE o.status IN ('INITIATED', 'PROCESSING', 'PENDING')`,
      ),
      this.dataSource.query(
        `SELECT count(*) FILTER (WHERE t.status = 'pending')::int AS pending,
                count(*) FILTER (WHERE t.status = 'pending'
                                   AND t."createdAt" < (now() AT TIME ZONE 'UTC') - interval '1 hour')::int AS over_hour,
                count(*) FILTER (WHERE t."reviewReason" IS NOT NULL AND t."reviewedAt" IS NULL)::int AS flagged
           FROM wallet_topups t
          WHERE t.status = 'pending'
             OR (t."reviewReason" IS NOT NULL AND t."reviewedAt" IS NULL)`,
      ),
    ]);
    return {
      recharges: {
        under15m: recharges.under15m,
        under1h: recharges.under1h,
        under24h: recharges.under24h,
        older: recharges.older,
      },
      rechargesOverHour: recharges.under24h + recharges.older,
      topups: topups.pending,
      topupsOverHour: topups.over_hour,
      flaggedWaiting: topups.flagged,
    };
  }

  /** UTC bounds of an IST day range, refusing ranges the scans shouldn't be asked for. */
  private range(from: string, to: string): { start: string; end: string } {
    const start = istDayStartUtc(from);
    const end = istDayEndUtc(to);
    const days = daysBetween(from, to).length;
    if (days < 1) throw badFilter('The start date must not be after the end date.');
    if (days > MAX_RANGE_DAYS) throw badFilter(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
    return { start, end };
  }
}
