import { Injectable } from '@nestjs/common';
import { badFilter, istDayStartUtc, istToday } from './back-office-sql';
import { BankCheckHistory, BankChecksService } from './bank-checks.service';
import { DailySnapshotService, Snapshot } from './daily-snapshot.service';
import { addDays, DayFigures, MetricsService, Owed, PendingNow, rate, Split } from './metrics.service';

export interface SeriesPoint {
  date: string;
  topupSuccessPaise: number;
  rechargeSuccessPaise: number;
  topupSuccessRate: number | null;
  rechargeSuccessRate: number | null;
  /** From that day's snapshot (today: now); null when the day wasn't captured. */
  owedPaise: number | null;
}

export interface Averages {
  topupCount: number;
  topupSuccessPaise: number;
  topupSuccessRate: number | null;
  rechargeCount: number;
  rechargeSuccessPaise: number;
  rechargeSuccessRate: number | null;
  newUsers: number;
  activeUsers: number;
}

export interface DashboardWarning {
  code:
    | 'topup_rate_drop'
    | 'recharge_rate_drop'
    | 'recharges_pending_over_hour'
    | 'topups_pending_over_hour'
    | 'flagged_topups'
    | 'snapshot_missing'
    | 'bank_check_missing'
    | 'bank_check_mismatch';
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface Dashboard {
  asOf: string;
  today: string;
  owed: Owed;
  figures: { today: DayFigures; yesterday: DayFigures; sevenDayAverage: Averages };
  series: SeriesPoint[];
  splits: { days: number; gateways: Split[]; operators: Split[] };
  pending: PendingNow;
  /** Reward money given to users. */
  rewards: { todayPaise: number; yesterdayPaise: number; sevenDaysPaise: number };
  /** BO4: no amounts (every role sees the dashboard); the figures are on the bank check page. */
  bankCheck: {
    daysNotChecked: number;
    last: { date: string; status: 'ok' | 'mismatch' } | null;
    /** Days in the last 7 whose check found the account short. */
    shortDays: string[];
  };
  warnings: DashboardWarning[];
}

export interface DailyReport {
  date: string;
  /** `live`: today so far; `snapshot`: frozen; `computed`: a past day with no snapshot, read from today's records. */
  source: 'live' | 'snapshot' | 'computed';
  figures: DayFigures;
  gateways: Split[];
  operators: Split[];
  owed: { balancePaise: number; heldPaise: number; capturedAt: string } | null;
  capturedAt: string | null;
  rebuiltAt: string | null;
  /** Reward money given to users that day. */
  rewardsPaidPaise: number;
  /** BO4: a bank-checked day's snapshot is locked (no rebuild). */
  bankChecked: boolean;
}

const SERIES_DAYS = 30;
const CACHE_MS = 60_000;
/** A rate needs this many finished attempts on both sides before a drop is worth a warning. */
const MIN_ATTEMPTS_FOR_RATE_WARNING = 5;
const RATE_DROP_POINTS = 10;

/**
 * Back office BO2.3 (docs/plan-cms-back-office-lean.md): the dashboard and the daily report. Trends are read live
 * from the source tables (cheap at this volume, and never missing a day); the "owed to users" line and past daily
 * reports come from the frozen snapshots, because those can't be recomputed later.
 */
@Injectable()
export class DashboardService {
  private cached: { at: number; value: Dashboard } | null = null;

  constructor(
    private readonly metrics: MetricsService,
    private readonly snapshots: DailySnapshotService,
    private readonly bankChecks: BankChecksService,
  ) {}

  /** Cached for 60 s per process: the page refreshes itself, and many staff may have it open. */
  async dashboard(): Promise<Dashboard> {
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.value;
    const value = await this.build();
    this.cached = { at: Date.now(), value };
    return value;
  }

  /** Tests and a future "refresh now" button. */
  clearCache(): void {
    this.cached = null;
  }

  async dailyReport(day: string): Promise<DailyReport> {
    istDayStartUtc(day); // validates
    const today = istToday();
    if (day > today) throw badFilter('That day has not happened yet.');

    const rewardsPaidPaise = await this.metrics.rewardsPaid(day, day);
    if (day < today) {
      const snapshot = await this.snapshots.read(day);
      if (snapshot) return reportFromSnapshot(snapshot, rewardsPaidPaise, await this.bankChecks.isChecked(day));
    }

    const [figures, splits, owed] = await Promise.all([
      this.metrics.figuresForDay(day),
      this.metrics.splits(day, day),
      day === today ? this.metrics.owedNow() : null,
    ]);
    return {
      date: day,
      source: day === today ? 'live' : 'computed',
      figures,
      gateways: splits.gateways,
      operators: splits.operators,
      owed: owed && {
        balancePaise: owed.balancePaise,
        heldPaise: owed.heldPaise,
        capturedAt: new Date().toISOString(),
      },
      capturedAt: null,
      rebuiltAt: null,
      rewardsPaidPaise,
      bankChecked: false,
    };
  }

  private async build(): Promise<Dashboard> {
    const today = istToday();
    const yesterday = addDays(today, -1);
    const from = addDays(today, -(SERIES_DAYS - 1));

    const [days, splits, owed, pending, snapshots, checks, todayPaise, yesterdayPaise, sevenDaysPaise] =
      await Promise.all([
        this.metrics.figuresByDay(from, today),
        this.metrics.splits(from, today),
        this.metrics.owedNow(),
        this.metrics.pendingNow(),
        this.snapshots.readRange(from, yesterday),
        this.bankChecks.history(),
        this.metrics.rewardsPaid(today, today),
        this.metrics.rewardsPaid(yesterday, yesterday),
        this.metrics.rewardsPaid(addDays(today, -7), yesterday),
      ]);
    const bankCheck = bankCheckSummary(checks, addDays(today, -7));

    const owedByDay = new Map(snapshots.map((s) => [s.date, s.owedToUsersPaise]));
    const series: SeriesPoint[] = days.map((d) => ({
      date: d.date,
      topupSuccessPaise: d.topups.successPaise,
      rechargeSuccessPaise: d.recharges.successPaise,
      topupSuccessRate: d.topups.successRate,
      rechargeSuccessRate: d.recharges.successRate,
      owedPaise: d.date === today ? owed.balancePaise : (owedByDay.get(d.date) ?? null),
    }));

    const todayFigures = days[days.length - 1];
    const lastSeven = days.slice(-8, -1);
    const average = averageOf(lastSeven);

    return {
      asOf: new Date().toISOString(),
      today,
      owed,
      figures: { today: todayFigures, yesterday: days[days.length - 2], sevenDayAverage: average },
      series,
      splits: { days: SERIES_DAYS, ...splits },
      pending,
      rewards: { todayPaise, yesterdayPaise, sevenDaysPaise },
      bankCheck,
      warnings: warningsFor(todayFigures, lastSeven, pending, owedByDay.has(yesterday), bankCheck),
    };
  }
}

export function reportFromSnapshot(snapshot: Snapshot, rewardsPaidPaise: number, bankChecked = false): DailyReport {
  return {
    date: snapshot.date,
    source: 'snapshot',
    figures: snapshot.figures,
    gateways: snapshot.gateways,
    operators: snapshot.operators,
    owed:
      snapshot.owedToUsersPaise === null
        ? null
        : {
            balancePaise: snapshot.owedToUsersPaise,
            heldPaise: snapshot.heldPaise ?? 0,
            capturedAt: snapshot.owedCapturedAt!,
          },
    capturedAt: snapshot.capturedAt,
    rebuiltAt: snapshot.rebuiltAt,
    rewardsPaidPaise,
    bankChecked,
  };
}

function bankCheckSummary(history: BankCheckHistory, weekAgo: string): Dashboard['bankCheck'] {
  const checked = history.days.filter((d) => d.state === 'ok' || d.state === 'mismatch');
  return {
    daysNotChecked: history.daysNotChecked,
    last: checked[0] ? { date: checked[0].date, status: checked[0].state as 'ok' | 'mismatch' } : null,
    shortDays: checked.filter((d) => d.state === 'mismatch' && d.date >= weekAgo).map((d) => d.date),
  };
}

function averageOf(days: DayFigures[]): Averages {
  const sum = (pick: (d: DayFigures) => number) => days.reduce((total, d) => total + pick(d), 0);
  const mean = (pick: (d: DayFigures) => number) => (days.length ? Math.round(sum(pick) / days.length) : 0);
  return {
    topupCount: mean((d) => d.topups.count),
    topupSuccessPaise: mean((d) => d.topups.successPaise),
    topupSuccessRate: rate(
      sum((d) => d.topups.success),
      sum((d) => d.topups.success + d.topups.failed + d.topups.refunded),
    ),
    rechargeCount: mean((d) => d.recharges.count),
    rechargeSuccessPaise: mean((d) => d.recharges.successPaise),
    rechargeSuccessRate: rate(
      sum((d) => d.recharges.success),
      sum((d) => d.recharges.success + d.recharges.failed),
    ),
    newUsers: mean((d) => d.newUsers),
    activeUsers: mean((d) => d.activeUsers),
  };
}

/** BO2.6: what staff should look at now. */
export function warningsFor(
  today: DayFigures,
  lastSeven: DayFigures[],
  pending: PendingNow,
  yesterdayCaptured: boolean,
  bankCheck?: Dashboard['bankCheck'],
): DashboardWarning[] {
  const warnings: DashboardWarning[] = [];

  const rateDrop = (
    label: string,
    code: DashboardWarning['code'],
    success: (d: DayFigures) => number,
    finished: (d: DayFigures) => number,
  ) => {
    const weekFinished = lastSeven.reduce((t, d) => t + finished(d), 0);
    const weekRate = rate(
      lastSeven.reduce((t, d) => t + success(d), 0),
      weekFinished,
    );
    const todayRate = rate(success(today), finished(today));
    if (
      todayRate === null ||
      weekRate === null ||
      finished(today) < MIN_ATTEMPTS_FOR_RATE_WARNING ||
      weekFinished < MIN_ATTEMPTS_FOR_RATE_WARNING
    ) {
      return;
    }
    if (todayRate < weekRate - RATE_DROP_POINTS) {
      warnings.push({
        code,
        severity: 'error',
        message: `${label} success rate today is ${todayRate}%, against ${weekRate}% over the last 7 days.`,
      });
    }
  };
  rateDrop(
    'Top-up',
    'topup_rate_drop',
    (d) => d.topups.success,
    (d) => d.topups.success + d.topups.failed + d.topups.refunded,
  );
  rateDrop(
    'Recharge',
    'recharge_rate_drop',
    (d) => d.recharges.success,
    (d) => d.recharges.success + d.recharges.failed,
  );

  if (pending.rechargesOverHour > 0) {
    warnings.push({
      code: 'recharges_pending_over_hour',
      severity: 'warning',
      message: `${pending.rechargesOverHour} recharge${plural(pending.rechargesOverHour)} pending for over an hour.`,
    });
  }
  if (pending.topupsOverHour > 0) {
    warnings.push({
      code: 'topups_pending_over_hour',
      severity: 'warning',
      message: `${pending.topupsOverHour} top-up${plural(pending.topupsOverHour)} pending for over an hour.`,
    });
  }
  if (pending.flaggedWaiting > 0) {
    warnings.push({
      code: 'flagged_topups',
      severity: 'warning',
      message: `${pending.flaggedWaiting} top-up${plural(pending.flaggedWaiting)} flagged and waiting for review.`,
    });
  }
  if (!yesterdayCaptured) {
    warnings.push({
      code: 'snapshot_missing',
      severity: 'info',
      message: "Yesterday's report isn't frozen yet. It is captured at five past each hour.",
    });
  }
  if (bankCheck?.shortDays.length) {
    warnings.push({
      code: 'bank_check_mismatch',
      severity: 'error',
      message: `The bank account was short of what users are owed on ${bankCheck.shortDays.join(', ')}.`,
    });
  }
  if (bankCheck?.daysNotChecked) {
    warnings.push({
      code: 'bank_check_missing',
      severity: 'warning',
      message: `${bankCheck.daysNotChecked} day${plural(bankCheck.daysNotChecked)} not bank-checked yet.`,
    });
  }
  return warnings;
}

const plural = (n: number) => (n === 1 ? '' : 's');
