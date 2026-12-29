import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import type { BankCheckStatus } from '@modules/database/entities/daily-bank-check.entity';
import { effectiveGatewayConfig, SETTLEMENT_DELAY_DEFAULT_DAYS } from '@modules/payments/gateway-config';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager } from 'typeorm';
import { badFilter, istDayEndUtc, istDayStartUtc, istToday, toNumber } from './back-office-sql';
import { DailySnapshotService, Snapshot } from './daily-snapshot.service';
import { addDays, MetricsService } from './metrics.service';
import { OwnerAlertsService } from './owner-alerts.service';

/**
 * How far below zero the gap may go and still be `ok` (plan BO4.2: default ₹0). Any shortfall needs an explanation.
 * Kept in code, not env, until the owner asks for a different value.
 */
export const BANK_CHECK_TOLERANCE_PAISE = 0;
/** A day not checked by this IST hour on the next day raises an owner alert (BO4.3). */
export const BANK_CHECK_DUE_HOUR_IST = 12;
/** How far back the history list and the "days not checked" count look. */
export const BANK_CHECK_HISTORY_DAYS = 30;
/**
 * "Owed to users" must have been counted within this long after the day ended (normally 00:05 IST): counted later, it
 * has hours of the next day's spending and top-ups in it, and the comparison could hide a shortfall.
 */
export const OWED_CAPTURE_WINDOW_MINUTES = 120;
const MIN_EXPLANATION = 10;

export interface BankCheckView {
  date: string;
  bankClosingPaise: number;
  owedToUsersPaise: number;
  rewardAccountPaise: number;
  unsettledEstimatePaise: number;
  gapPaise: number;
  tolerancePaise: number;
  status: BankCheckStatus;
  note: string | null;
  explanation: string | null;
  enteredByEmail: string;
  checkedAt: string;
  correctedAt: string | null;
  correctedByEmail: string | null;
}

export interface UnsettledGateway {
  gateway: string;
  delayDays: number;
  /** Successful top-ups created on the last `delayDays` IST days up to the checked day. */
  paise: number;
  count: number;
}

/** Everything the bank check page shows for one day. */
export interface BankCheckDay {
  date: string;
  /** False when there is nothing to compare with yet; `reason` says why. */
  checkable: boolean;
  reason: string | null;
  owed: { balancePaise: number; heldPaise: number; capturedAt: string | null } | null;
  topupsByGateway: Snapshot['gateways'];
  topupSuccessPaise: number | null;
  rechargeSuccessPaise: number | null;
  /** The rewards account when owed was counted; null on days from before the account. */
  rewardAccountPaise: number | null;
  /** Invite and scratch card money given that day: it left the rewards account and is now owed to users. */
  rewardsPaidPaise: number;
  unsettled: { totalPaise: number; byGateway: UnsettledGateway[] };
  tolerancePaise: number;
  check: BankCheckView | null;
}

export type BankCheckDayState = 'ok' | 'mismatch' | 'not_checked' | 'no_figure' | 'no_snapshot';

export interface BankCheckHistory {
  days: { date: string; state: BankCheckDayState; gapPaise: number | null }[];
  /**
   * Checkable days with no check, since checks began (the first check, or yesterday if none yet). Yesterday counts only
   * once it is due (12:00 IST), so the figure isn't raised every morning before anyone could have checked.
   */
  daysNotChecked: number;
}

const SELECT_CHECK = `
  SELECT date::text AS date, "bankClosingPaise", "owedToUsersPaise", "rewardAccountPaise", "unsettledEstimatePaise",
         "gapPaise", "tolerancePaise", status, note, explanation, "enteredByEmail",
         to_char("checkedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "checkedAt",
         to_char("correctedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "correctedAt",
         "correctedByEmail"
    FROM daily_bank_checks`;

const rule = (message: string, status = HttpStatus.CONFLICT) =>
  cmsError(ErrorCodes.CMS_BANK_CHECK_RULE, status, message);

/**
 * Back office BO4 (docs/plan-cms-back-office-lean.md, D7): the daily bank check. Staff type the company account's
 * closing balance for a finished IST day; it is compared with that day's snapshot, "owed to users" plus the
 * rewards account, after adding the gateway money probably not paid in yet. A shortfall beyond the tolerance is a mismatch: it needs an explanation and alerts
 * the owner. A surplus is normal (the company's own money: commission, fees, capital) and is just shown.
 *
 * Moves no money. Lock order: the snapshot row (FOR SHARE here; FOR UPDATE in a rebuild) then the check row, so a
 * rebuild and a check of the same day can't interleave.
 */
@Injectable()
export class BankChecksService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: CmsAuditService,
    private readonly alerts: OwnerAlertsService,
    private readonly snapshots: DailySnapshotService,
    private readonly metrics: MetricsService,
  ) {}

  async day(day: string): Promise<BankCheckDay> {
    this.assertOver(day);
    const [snapshot, check, rewardsPaidPaise] = await Promise.all([
      this.snapshots.read(day),
      this.read(day),
      this.metrics.rewardsPaid(day, day),
    ]);
    const unsettled = await this.unsettled(day, owedCutoff(day, snapshot), this.dataSource);
    const why = whyNotCheckable(snapshot, day);
    return {
      date: day,
      checkable: !check && why === null,
      reason: check ? null : why,
      owed:
        snapshot && snapshot.owedToUsersPaise !== null
          ? {
              balancePaise: snapshot.owedToUsersPaise,
              heldPaise: snapshot.heldPaise ?? 0,
              capturedAt: snapshot.owedCapturedAt,
            }
          : null,
      topupsByGateway: snapshot?.gateways ?? [],
      topupSuccessPaise: snapshot?.figures.topups.successPaise ?? null,
      rechargeSuccessPaise: snapshot?.figures.recharges.successPaise ?? null,
      rewardAccountPaise: snapshot?.rewardAccountPaise ?? null,
      rewardsPaidPaise,
      unsettled,
      tolerancePaise: BANK_CHECK_TOLERANCE_PAISE,
      check,
    };
  }

  async history(now = Date.now()): Promise<BankCheckHistory> {
    const yesterday = addDays(istToday(now), -1);
    const yesterdayDue = istHour(now) >= BANK_CHECK_DUE_HOUR_IST;
    const from = addDays(yesterday, -(BANK_CHECK_HISTORY_DAYS - 1));
    const [snapshots, checks, [first]] = await Promise.all([
      this.snapshots.readRange(from, yesterday),
      this.dataSource.query(
        `SELECT date::text AS date, status, "gapPaise" FROM daily_bank_checks WHERE date BETWEEN $1::date AND $2::date`,
        [from, yesterday],
      ),
      this.dataSource.query(`SELECT min(date)::text AS date FROM daily_bank_checks`),
    ]);
    const snapshotByDay = new Map(snapshots.map((s) => [s.date, s]));
    const checkByDay = new Map<string, { status: BankCheckStatus; gapPaise: string }>(
      checks.map((c: { date: string; status: BankCheckStatus; gapPaise: string }) => [c.date, c]),
    );
    const since: string = first?.date ?? yesterday;

    const days: BankCheckHistory['days'] = [];
    let daysNotChecked = 0;
    for (let d = yesterday; d >= from; d = addDays(d, -1)) {
      const check = checkByDay.get(d);
      const snapshot = snapshotByDay.get(d);
      let state: BankCheckDayState;
      if (check) state = check.status;
      else if (!snapshot) state = 'no_snapshot';
      else if (whyNotCheckable(snapshot, d)) state = 'no_figure';
      else state = 'not_checked';
      if (state === 'not_checked' && d >= since && (d < yesterday || yesterdayDue)) daysNotChecked += 1;
      days.push({ date: d, state, gapPaise: check ? toNumber(check.gapPaise) : null });
    }
    return { days, daysNotChecked };
  }

  async record(
    actor: CmsActor,
    input: { date: string; bankClosingPaise: number; note?: string; explanation?: string },
  ): Promise<BankCheckView> {
    this.assertOver(input.date);
    return this.audit.audited(actor, 'bank_check.record', 'bank_check', async (m) => {
      const snapshot = await this.lockSnapshot(input.date, m);
      const why = whyNotCheckable(snapshot, input.date);
      if (why) throw rule(why);
      if (await this.read(input.date, m)) {
        throw rule('This day is already checked. A super admin can correct the entry.');
      }

      const unsettled = await this.unsettled(input.date, owedCutoff(input.date, snapshot), m);
      const figures = compare(input.bankClosingPaise, {
        owedToUsersPaise: snapshot!.owedToUsersPaise!,
        rewardAccountPaise: snapshot!.rewardAccountPaise ?? 0,
        unsettledEstimatePaise: unsettled.totalPaise,
      });
      requireExplanation(figures.status, input.explanation);

      const inserted = await m.query(
        `INSERT INTO daily_bank_checks (date, "bankClosingPaise", "owedToUsersPaise", "rewardAccountPaise",
                                        "unsettledEstimatePaise", "gapPaise", "tolerancePaise", status, note,
                                        explanation, "enteredBy", "enteredByEmail")
         VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (date) DO NOTHING
         RETURNING date`,
        [
          input.date,
          input.bankClosingPaise,
          snapshot!.owedToUsersPaise,
          snapshot!.rewardAccountPaise ?? 0,
          unsettled.totalPaise,
          figures.gapPaise,
          BANK_CHECK_TOLERANCE_PAISE,
          figures.status,
          input.note?.trim() || null,
          input.explanation?.trim() || null,
          actor.id,
          actor.email ?? 'unknown',
        ],
      );
      // Two people saving the same day at once: the snapshot lock is shared, so the primary key decides.
      if (!inserted.length) throw rule('This day was just checked by someone else.');

      const view = (await this.read(input.date, m))!;
      if (view.status === 'mismatch') {
        await this.alerts.add(m, actor, {
          kind: 'bank_check.mismatch',
          severity: 'error',
          entityType: 'bank_check',
          entityId: view.date,
          summary: `Bank check ${view.date}: the account is short by ${formatPaise(-view.gapPaise)} against what users are owed and the rewards account. ${actor.email} explained: ${view.explanation}`,
        });
      }
      return { result: view, entityId: view.date, after: view };
    });
  }

  /** Super admin: change a recorded check's balance (and explanation), with a reason. The compared figures stay. */
  async correct(
    actor: CmsActor,
    day: string,
    input: { bankClosingPaise: number; note?: string; explanation?: string; reason: string },
  ): Promise<BankCheckView> {
    istDayStartUtc(day); // validates the calendar date (the DTO checks the format only)
    return this.audit.audited(actor, 'bank_check.correct', 'bank_check', async (m) => {
      const [locked] = await m.query(`SELECT date FROM daily_bank_checks WHERE date = $1::date FOR UPDATE`, [day]);
      if (!locked) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'No bank check for this day');
      const before = (await this.read(day, m))!;
      const figures = compare(input.bankClosingPaise, before);
      requireExplanation(figures.status, input.explanation);

      await m.query(
        `UPDATE daily_bank_checks
            SET "bankClosingPaise" = $2, "gapPaise" = $3, status = $4, note = $5, explanation = $6,
                "correctedAt" = now(), "correctedByEmail" = $7
          WHERE date = $1::date`,
        [
          day,
          input.bankClosingPaise,
          figures.gapPaise,
          figures.status,
          input.note === undefined ? before.note : input.note.trim() || null,
          figures.status === 'mismatch' ? input.explanation!.trim() : input.explanation?.trim() || null,
          actor.email ?? 'unknown',
        ],
      );
      const after = (await this.read(day, m))!;
      await this.alerts.add(m, actor, {
        kind: 'bank_check.corrected',
        severity: after.status === 'mismatch' ? 'error' : 'warning',
        entityType: 'bank_check',
        entityId: day,
        summary:
          `${actor.email} corrected the bank check for ${day}: ${formatPaise(before.bankClosingPaise)} → ` +
          `${formatPaise(after.bankClosingPaise)}, now ${after.status === 'ok' ? 'covered' : `short by ${formatPaise(-after.gapPaise)}`}. Reason: ${input.reason}`,
      });
      return { result: after, entityId: day, before, after: { ...after, reason: input.reason } };
    });
  }

  /**
   * BO4.3, run hourly by every instance: once it is past noon IST, yesterday's missing check raises one owner alert
   * (the partial unique index on alerts keeps it to one across instances and runs). Returns true when it raised it.
   */
  async remindIfYesterdayUnchecked(now = Date.now()): Promise<boolean> {
    if (istHour(now) < BANK_CHECK_DUE_HOUR_IST) return false;
    const yesterday = addDays(istToday(now), -1);
    if (await this.read(yesterday)) return false;
    const snapshot = await this.snapshots.read(yesterday);
    const why = whyNotCheckable(snapshot, yesterday);
    return this.alerts.addOnce({
      kind: 'bank_check.overdue',
      severity: 'warning',
      entityType: 'bank_check',
      entityId: yesterday,
      summary: why
        ? `The bank check for ${yesterday} can't be done: ${why}`
        : `Nobody has done the bank check for ${yesterday} yet (due by ${BANK_CHECK_DUE_HOUR_IST}:00).`,
    });
  }

  /** True when the day has a bank check; a rebuild of its snapshot is then refused (BO4.3). */
  async isChecked(day: string, m: EntityManager | DataSource = this.dataSource): Promise<boolean> {
    return (await m.query(`SELECT 1 FROM daily_bank_checks WHERE date = $1::date`, [day])).length > 0;
  }

  private async read(day: string, m: EntityManager | DataSource = this.dataSource): Promise<BankCheckView | null> {
    const [row] = await m.query(`${SELECT_CHECK} WHERE date = $1::date`, [day]);
    return row ? toView(row) : null;
  }

  private async lockSnapshot(day: string, m: EntityManager): Promise<Snapshot | null> {
    await m.query(`SELECT 1 FROM daily_money_snapshots WHERE date = $1::date FOR SHARE`, [day]);
    return this.snapshots.read(day, m);
  }

  /**
   * Gateway money that is in "owed to users" but probably not in the bank at the end of `day` (an estimate):
   * - top-up credits on the last `delayDays` IST days up to and including `day`, per gateway (not paid out yet);
   * - every top-up credit after the day ended but before owed was counted (`untilUtc`): in owed, never in that
   *   day's closing balance.
   * Goes by the wallet credit time, so it matches what the owed figure includes.
   */
  private async unsettled(
    day: string,
    untilUtc: string,
    m: EntityManager | DataSource,
  ): Promise<BankCheckDay['unsettled']> {
    const stored: { name: PaymentGateway; config: unknown }[] = await m.query(
      `SELECT name::text AS name, config FROM payment_gateways`,
    );
    const delayFor = new Map<string, number>(
      stored.map((g) => [g.name, effectiveGatewayConfig(g.name, g.config).config.settlement.delayDays]),
    );
    // A gateway with no settings row (e.g. the demo gateway) gets the default delay.
    const delayOf = (gateway: string) => delayFor.get(gateway) ?? SETTLEMENT_DELAY_DEFAULT_DAYS;

    const longest = Math.max(SETTLEMENT_DELAY_DEFAULT_DAYS, ...delayFor.values());
    const byDay = await this.metrics.topupCreditsByGatewayAndDay(addDays(day, -(longest - 1)), untilUtc, m);

    const totals = new Map<string, UnsettledGateway>();
    for (const row of byDay) {
      const delayDays = delayOf(row.gateway);
      const afterTheDay = row.date > day;
      if (!afterTheDay && (delayDays === 0 || row.date <= addDays(day, -delayDays))) continue;
      const t = totals.get(row.gateway) ?? { gateway: row.gateway, delayDays, paise: 0, count: 0 };
      t.paise += row.paise;
      t.count += row.count;
      totals.set(row.gateway, t);
    }
    const byGateway = [...totals.values()].sort((a, b) => b.paise - a.paise || a.gateway.localeCompare(b.gateway));
    return { totalPaise: byGateway.reduce((sum, g) => sum + g.paise, 0), byGateway };
  }

  private assertOver(day: string): void {
    istDayStartUtc(day); // validates the format and the calendar date
    if (day >= istToday()) throw badFilter('Only a day that is over can be checked.');
  }
}

const istHour = (now: number) => new Date(now + 330 * 60_000).getUTCHours();

const utcMs = (utcText: string) => Date.parse(utcText.replace(' ', 'T') + 'Z');

/** The moment "owed to users" was counted, as UTC text; the day's end when there is no figure. */
function owedCutoff(day: string, snapshot: Snapshot | null): string {
  if (!snapshot?.owedCapturedAt) return istDayEndUtc(day);
  return snapshot.owedCapturedAt.replace('T', ' ').replace('Z', '');
}

function whyNotCheckable(snapshot: Snapshot | null, day: string): string | null {
  if (!snapshot) return "the day's report isn't frozen yet (it is captured at five past each hour).";
  if (snapshot.owedToUsersPaise === null || !snapshot.owedCapturedAt) {
    return 'its report was frozen late, so there is no "owed to users" figure for it to be compared with.';
  }
  const lateBy = (Date.parse(snapshot.owedCapturedAt) - utcMs(istDayEndUtc(day))) / 60_000;
  if (lateBy > OWED_CAPTURE_WINDOW_MINUTES) {
    return `"owed to users" was counted ${Math.round(lateBy / 60)} hours after the day ended, so it includes the next day's activity and can't be compared with that day's closing balance.`;
  }
  return null;
}

type MustHold = Pick<BankCheckView, 'owedToUsersPaise' | 'rewardAccountPaise' | 'unsettledEstimatePaise'>;

function compare(bankPaise: number, must: MustHold) {
  const gapPaise = bankPaise + must.unsettledEstimatePaise - must.owedToUsersPaise - must.rewardAccountPaise;
  const status: BankCheckStatus = gapPaise < -BANK_CHECK_TOLERANCE_PAISE ? 'mismatch' : 'ok';
  return { gapPaise, status };
}

function requireExplanation(status: BankCheckStatus, explanation?: string): void {
  if (status === 'mismatch' && (explanation?.trim().length ?? 0) < MIN_EXPLANATION) {
    throw rule(
      `The account doesn't cover what users are owed and the rewards account. Explain why (at least ${MIN_EXPLANATION} characters).`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}

function toView(row: Record<string, any>): BankCheckView {
  return {
    ...row,
    bankClosingPaise: toNumber(row.bankClosingPaise),
    owedToUsersPaise: toNumber(row.owedToUsersPaise),
    rewardAccountPaise: toNumber(row.rewardAccountPaise),
    unsettledEstimatePaise: toNumber(row.unsettledEstimatePaise),
    gapPaise: toNumber(row.gapPaise),
    tolerancePaise: toNumber(row.tolerancePaise),
  } as BankCheckView;
}
