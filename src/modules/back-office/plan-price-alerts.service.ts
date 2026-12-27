import type { CmsActor } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import { PlansSyncService } from '@modules/mobile-plans/plans-sync.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PLAN_PRICE_MISMATCH_EVENT, PlanPriceMismatchEvent } from '@shared/constants/events';
import { formatPaise, rupeesToPaise } from '@shared/helpers/money';
import { DataSource, EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor, isoText, Params, toNumber } from './back-office-sql';
import type { Page } from './money-records.service';
import { OwnerAlertsService } from './owner-alerts.service';

export interface PlanPriceAlertView {
  id: string;
  planId: string;
  planName: string | null;
  operatorId: string;
  circleId: string;
  /** What the last refused customer saw, and the plan's price at that moment. */
  shownPaise: number;
  chargedPricePaise: number;
  /** The plan's price right now; null when the plan no longer exists. */
  livePricePaise: number | null;
  refusedCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  /** `on_sale`, `hidden` by staff, or `withdrawn` by the plans provider. */
  planState: 'on_sale' | 'hidden' | 'withdrawn';
  reviewedAt: string | null;
  reviewedByEmail: string | null;
  reviewNote: string | null;
}

/** Written by the system, not by a person. */
const SYSTEM_ACTOR: CmsActor = { id: null, email: 'system', ip: null, userAgent: null };

/**
 * M11.9 for staff: recharges refused because the plan's price was not the one the customer saw. Staff can check the
 * price, refresh that operator's plans, stop selling the plan, and mark the alert as handled. Moves no money.
 */
@Injectable()
export class PlanPriceAlertsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly alerts: OwnerAlertsService,
    private readonly plansSync: PlansSyncService,
    private readonly monitor: MonitoringService,
  ) {}

  /**
   * One open row per plan and new price; more refusals only raise its count. The owner is told once per row. A failure
   * here is logged and goes no further: the customer has already been answered.
   */
  @OnEvent(PLAN_PRICE_MISMATCH_EVENT)
  async record(event: PlanPriceMismatchEvent): Promise<void> {
    try {
      await this.dataSource.transaction(async (m) => {
        const [row] = await m.query(
          `INSERT INTO plan_price_alerts
             ("planId", "operatorId", "circleId", "planName", "shownPaise", "currentPaise", "lastUserId")
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT ("planId", "currentPaise") WHERE "reviewedAt" IS NULL
           DO UPDATE SET "refusedCount" = plan_price_alerts."refusedCount" + 1, "lastSeenAt" = now(),
                         "shownPaise" = EXCLUDED."shownPaise", "lastUserId" = EXCLUDED."lastUserId"
           RETURNING id, "refusedCount"`,
          [
            event.planId,
            event.operatorId,
            event.circleId,
            event.planName?.slice(0, 255) ?? null,
            event.shownPaise,
            event.currentPaise,
            event.userId,
          ],
        );
        if (row.refusedCount > 1) return;
        await this.alerts.add(m, SYSTEM_ACTOR, {
          kind: 'plan.price_changed',
          severity: 'warning',
          entityType: 'plan_price_alert',
          entityId: row.id,
          summary: `A recharge was refused: ${event.operatorId} / ${event.circleId} plan "${event.planName ?? event.planId}" was shown at ${formatPaise(event.shownPaise)} but costs ${formatPaise(event.currentPaise)}. Nobody was charged.`,
        });
      });
    } catch (error) {
      this.monitor.error('Could not record a plan price alert', { error, data: { planId: event.planId } });
    }
  }

  /** `open` (not handled yet) or `reviewed`, the latest first. */
  async list(state: 'open' | 'reviewed', limit: number, rawCursor?: string): Promise<Page<PlanPriceAlertView>> {
    const cursor = decodeCursor(rawCursor);
    const p = new Params();
    const sortCol = state === 'open' ? 'a."lastSeenAt"' : 'a."reviewedAt"';
    const where = [`a."reviewedAt" IS ${state === 'open' ? '' : 'NOT '}NULL`];
    if (cursor) where.push(`(${sortCol}, a.id) < (${p.add(cursor.t)}::timestamptz, ${p.add(cursor.id)}::uuid)`);

    const rows: Record<string, any>[] = await this.dataSource.query(
      `SELECT a.*, ${isoText('a."firstSeenAt"', false)} AS first_seen, ${isoText('a."lastSeenAt"', false)} AS last_seen,
              ${isoText('a."reviewedAt"', false)} AS reviewed, ${isoText(sortCol, false)} AS sort_t,
              p.amount AS live_amount, p."isActive" AS is_active, p."hiddenAt" AS hidden_at
         FROM plan_price_alerts a LEFT JOIN mobile_plans p ON p.id = a."planId"
        WHERE ${where.join(' AND ')}
        ORDER BY ${sortCol} DESC, a.id DESC
        LIMIT ${p.add(limit + 1)}`,
      p.values,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((r) => ({
        id: r.id,
        planId: r.planId,
        planName: r.planName,
        operatorId: r.operatorId,
        circleId: r.circleId,
        shownPaise: toNumber(r.shownPaise),
        chargedPricePaise: toNumber(r.currentPaise),
        livePricePaise: r.live_amount == null ? null : rupeesToPaise(r.live_amount),
        refusedCount: r.refusedCount,
        firstSeenAt: r.first_seen,
        lastSeenAt: r.last_seen,
        planState: r.hidden_at ? 'hidden' : r.is_active ? 'on_sale' : 'withdrawn',
        reviewedAt: r.reviewed,
        reviewedByEmail: r.reviewedByEmail,
        reviewNote: r.reviewNote,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor({ t: last.sort_t, id: last.id }) : null,
    };
  }

  async openCount(): Promise<number> {
    const [row] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM plan_price_alerts WHERE "reviewedAt" IS NULL`,
    );
    return row.n;
  }

  /** Marks an alert as handled, with a note. Once only. */
  async review(actor: CmsActor, id: string, note: string, m: EntityManager) {
    const [updated] = await m.query(
      `UPDATE plan_price_alerts SET "reviewedAt" = now(), "reviewedBy" = $2, "reviewedByEmail" = $3, "reviewNote" = $4
        WHERE id = $1 AND "reviewedAt" IS NULL
        RETURNING id`,
      [id, actor.id, actor.email, note],
    );
    if (!updated.length) {
      await this.mustFind(id, m);
      throw cmsError(ErrorCodes.CMS_MONEY_ACTION_RULE, HttpStatus.CONFLICT, 'This alert has already been handled.');
    }
    return { result: { id, reviewed: true }, entityId: id, after: { reviewNote: note } };
  }

  /** Stops or restarts selling the alert's plan. A recharge already started is not affected. */
  async setPlanHidden(id: string, hidden: boolean, m: EntityManager) {
    const alert = await this.mustFind(id, m);
    const [updated] = await m.query(
      `UPDATE mobile_plans SET "hiddenAt" = ${hidden ? 'coalesce("hiddenAt", now())' : 'NULL'}, "updatedAt" = now()
        WHERE id = $1 RETURNING id`,
      [alert.planId],
    );
    if (!updated.length) {
      throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'This plan no longer exists.');
    }
    return { result: { planId: alert.planId, hidden }, entityId: alert.planId, after: { hidden } };
  }

  /** Clears the cached lists the app reads, once the change has committed. */
  async forgetCachedPlans(id: string): Promise<void> {
    const alert = await this.mustFind(id, this.dataSource.manager);
    await this.plansSync.forgetCached(alert.operatorId, alert.circleId);
  }

  /** Asks the plans provider for this operator and circle now (one paid API call) instead of waiting for tonight. */
  async refreshPlans(id: string): Promise<{ planCount: number }> {
    if (!this.plansSync.isConfigured()) {
      throw cmsError(
        ErrorCodes.CMS_MONEY_ACTION_RULE,
        HttpStatus.CONFLICT,
        'No plans provider is connected yet, so there is nothing to refresh from.',
      );
    }
    const alert = await this.mustFind(id, this.dataSource.manager);
    try {
      return { planCount: await this.plansSync.syncByCode(alert.operatorId, alert.circleId) };
    } catch (error) {
      this.monitor.error('Plan refresh from the CMS failed', { error, data: { alertId: id } });
      throw cmsError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        HttpStatus.BAD_GATEWAY,
        'The plans provider did not answer properly. Nothing was changed; try again later.',
      );
    }
  }

  private async mustFind(
    id: string,
    m: EntityManager,
  ): Promise<{ planId: string; operatorId: string; circleId: string }> {
    const [row] = await m.query(`SELECT "planId", "operatorId", "circleId" FROM plan_price_alerts WHERE id = $1`, [id]);
    if (!row) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Alert not found');
    return row;
  }
}
