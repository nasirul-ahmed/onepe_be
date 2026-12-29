import { cmsError } from '@modules/cms/cms-errors';
import type { SnapshotSplit } from '@modules/database/entities/daily-money-snapshot.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { DataSource, EntityManager } from 'typeorm';
import { badFilter, istDayStartUtc, istToday, toNumber } from './back-office-sql';
import { addDays, DayFigures, MetricsService, rate } from './metrics.service';

/** A snapshot row as the back office uses it: money in paise, times as ISO text. */
export interface Snapshot {
  date: string;
  figures: DayFigures;
  gateways: SnapshotSplit[];
  operators: SnapshotSplit[];
  owedToUsersPaise: number | null;
  heldPaise: number | null;
  /** The rewards account at the same moment; null before the account existed. */
  rewardAccountPaise: number | null;
  owedCapturedAt: string | null;
  capturedAt: string;
  capturedBy: string;
  rebuiltAt: string | null;
}

const SELECT_SNAPSHOT = `
  SELECT date::text AS date, "owedToUsersPaise", "heldPaise", "rewardAccountPaise",
         to_char("owedCapturedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "owedCapturedAt",
         "topupCount", "topupSuccessCount", "topupFailedCount", "topupRefundedCount", "topupPendingCount",
         "topupSuccessPaise", "rechargeCount", "rechargeSuccessCount", "rechargeFailedCount", "rechargePendingCount",
         "rechargeSuccessPaise", "flaggedTopupCount", "newUsers", "activeUsers", "byGateway", "byOperator",
         to_char("capturedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "capturedAt", "capturedBy",
         to_char("rebuiltAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "rebuiltAt"
    FROM daily_money_snapshots`;

/** Columns recomputed from the source tables; a rebuild replaces these and never the "owed" ones. */
const FLOW_COLUMNS = [
  'topupCount',
  'topupSuccessCount',
  'topupFailedCount',
  'topupRefundedCount',
  'topupPendingCount',
  'topupSuccessPaise',
  'rechargeCount',
  'rechargeSuccessCount',
  'rechargeFailedCount',
  'rechargePendingCount',
  'rechargeSuccessPaise',
  'flaggedTopupCount',
  'newUsers',
  'activeUsers',
  'byGateway',
  'byOperator',
] as const;

/** Parameters in the order `compute` returns them. */
const INSERT_SQL = `
  INSERT INTO daily_money_snapshots
         (date, "owedToUsersPaise", "heldPaise", "rewardAccountPaise", "owedCapturedAt", ${FLOW_COLUMNS.map((c) => `"${c}"`).join(', ')},
          "capturedBy")
  VALUES ($1::date, $2, $3, $4, CASE WHEN $5::boolean THEN now() END, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
          $16, $17, $18, $19, $20::jsonb, $21::jsonb, $22)`;

/**
 * Back office BO2.2 (docs/plan-cms-back-office-lean.md, D6): freezes each IST day's figures once it is over.
 *
 * The primary key on `date` is what makes capture safe to repeat: every instance's scheduler may try at once, and
 * `ON CONFLICT DO NOTHING` keeps the first row, so no Redis lock is needed. Nothing here moves money.
 */
@Injectable()
export class DailySnapshotService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly metrics: MetricsService,
  ) {}

  /** Writes `day`'s snapshot unless one exists. Returns true when this call wrote it. */
  async capture(day: string, capturedBy: string): Promise<boolean> {
    this.assertOver(day);
    const params = await this.compute(day, capturedBy);
    const rows = await this.dataSource.query(`${INSERT_SQL} ON CONFLICT (date) DO NOTHING RETURNING date`, params);
    return rows.length > 0;
  }

  /** Captures yesterday (IST) if nobody has yet: what the hourly scheduler calls. */
  async captureYesterdayIfMissing(): Promise<boolean> {
    const yesterday = addDays(istToday(), -1);
    if (await this.exists(yesterday)) return false;
    return this.capture(yesterday, 'scheduler');
  }

  /**
   * Recomputes a past day's flow figures from the source tables (super admin, audited by the caller in `m`). Keeps
   * the original "owed" figures: they can't be recomputed later. A day already bank-checked is refused (BO4.3): its
   * figures are what the check was made against. Locks the snapshot row first (the bank check takes it FOR SHARE).
   */
  async rebuild(day: string, actorId: string, m: EntityManager): Promise<{ before: Snapshot | null; after: Snapshot }> {
    this.assertOver(day);
    await m.query(`SELECT 1 FROM daily_money_snapshots WHERE date = $1::date FOR UPDATE`, [day]);
    if ((await m.query(`SELECT 1 FROM daily_bank_checks WHERE date = $1::date`, [day])).length) {
      throw cmsError(
        ErrorCodes.CMS_BANK_CHECK_RULE,
        HttpStatus.CONFLICT,
        "This day has been bank-checked, so its report is locked and can't be rebuilt.",
      );
    }
    const before = await this.read(day, m);
    const params = await this.compute(day, actorId);
    const updates = FLOW_COLUMNS.map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ');
    await m.query(`${INSERT_SQL} ON CONFLICT (date) DO UPDATE SET ${updates}, "rebuiltAt" = now()`, params);
    return { before, after: (await this.read(day, m))! };
  }

  async read(day: string, manager: EntityManager | DataSource = this.dataSource): Promise<Snapshot | null> {
    const [row] = await manager.query(`${SELECT_SNAPSHOT} WHERE date = $1::date`, [day]);
    return row ? toSnapshot(row) : null;
  }

  async readRange(from: string, to: string): Promise<Snapshot[]> {
    const rows = await this.dataSource.query(
      `${SELECT_SNAPSHOT} WHERE date BETWEEN $1::date AND $2::date ORDER BY date`,
      [from, to],
    );
    return rows.map(toSnapshot);
  }

  async exists(day: string): Promise<boolean> {
    const rows = await this.dataSource.query(`SELECT 1 FROM daily_money_snapshots WHERE date = $1::date`, [day]);
    return rows.length > 0;
  }

  /** Only finished IST days can be frozen. */
  private assertOver(day: string): void {
    istDayStartUtc(day); // validates the format and the calendar date
    if (day >= istToday()) throw badFilter('Only days that are over can be captured or rebuilt.');
  }

  /**
   * Reads the day's figures and, when the day is yesterday, the wallet totals as they stand now (the closest to the
   * day's end we can get). For an older day the totals would describe a later moment, so they stay null.
   */
  private async compute(day: string, capturedBy: string): Promise<unknown[]> {
    const [figures, splits] = await Promise.all([this.metrics.figuresForDay(day), this.metrics.splits(day, day)]);
    const captureOwed = day === addDays(istToday(), -1);
    const owed = captureOwed ? await this.metrics.bankMustHold(day) : null;
    const { topups: t, recharges: r } = figures;
    return [
      day,
      owed?.balancePaise ?? null,
      owed?.heldPaise ?? null,
      owed?.rewardAccountPaise ?? null,
      captureOwed,
      t.count,
      t.success,
      t.failed,
      t.refunded,
      t.pending,
      t.successPaise,
      r.count,
      r.success,
      r.failed,
      r.pending,
      r.successPaise,
      figures.flaggedTopups,
      figures.newUsers,
      figures.activeUsers,
      JSON.stringify(splits.gateways),
      JSON.stringify(splits.operators),
      capturedBy,
    ];
  }
}

function toSnapshot(row: Record<string, any>): Snapshot {
  const t = {
    count: row.topupCount,
    success: row.topupSuccessCount,
    failed: row.topupFailedCount,
    refunded: row.topupRefundedCount,
    pending: row.topupPendingCount,
    successPaise: toNumber(row.topupSuccessPaise),
  };
  const r = {
    count: row.rechargeCount,
    success: row.rechargeSuccessCount,
    failed: row.rechargeFailedCount,
    pending: row.rechargePendingCount,
    successPaise: toNumber(row.rechargeSuccessPaise),
  };
  return {
    date: row.date,
    figures: {
      date: row.date,
      topups: { ...t, successRate: rate(t.success, t.success + t.failed + t.refunded) },
      recharges: { ...r, successRate: rate(r.success, r.success + r.failed) },
      flaggedTopups: row.flaggedTopupCount,
      newUsers: row.newUsers,
      activeUsers: row.activeUsers,
    },
    gateways: row.byGateway ?? [],
    operators: row.byOperator ?? [],
    owedToUsersPaise: row.owedToUsersPaise === null ? null : toNumber(row.owedToUsersPaise),
    heldPaise: row.heldPaise === null ? null : toNumber(row.heldPaise),
    rewardAccountPaise: row.rewardAccountPaise === null ? null : toNumber(row.rewardAccountPaise),
    owedCapturedAt: row.owedCapturedAt,
    capturedAt: row.capturedAt,
    capturedBy: row.capturedBy,
    rebuiltAt: row.rebuiltAt,
  };
}
