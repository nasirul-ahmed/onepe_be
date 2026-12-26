import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import { MAX_RETRIES } from '@modules/database/repositories/service-order.repository';
import { MANUAL_SETTLE_MIN_AGE_MINUTES } from '@modules/service-order/service-order.processor';
import { ServiceOrderScheduler } from '@modules/service-order/service-order.scheduler';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor, isoText, Params, rupeesColumnToPaise, toNumber } from './back-office-sql';
import type { Page } from './money-records.service';
import { OwnerAlertsService } from './owner-alerts.service';

export interface PendingRecharge {
  id: string;
  userId: string;
  phone: string | null;
  target: string;
  operator: string | null;
  amountPaise: number;
  status: string;
  providerId: string | null;
  providerReferenceId: string | null;
  /** The system has given up asking the provider; a person must settle it. */
  parked: boolean;
  lastReason: string | null;
  retryCount: number;
  nextRetryAt: string | null;
  createdAt: string;
  ageMinutes: number;
  /** An open (unexpired) money-action request on this recharge, if any. */
  openRequestId: string | null;
  /** A person may ask to settle it now: processing/pending, and parked or past the manual-settle age. */
  settleable: boolean;
}

export interface FlaggedTopup {
  id: string;
  referenceId: string;
  userId: string;
  phone: string | null;
  amountPaise: number;
  gateway: string;
  status: string;
  reviewReason: string;
  createdAt: string;
  reviewedAt: string | null;
  reviewedByEmail: string | null;
  reviewNote: string | null;
}

/** The most rows the pending-recharges queue returns: anything near this is an incident, not a queue. */
export const PENDING_QUEUE_CAP = 200;

/**
 * Back office BO3.3 / BO3.5: what is waiting on a person. Reads only, apart from marking a flagged top-up reviewed
 * (no money moves; fixing a top-up's money is a separate action).
 */
@Injectable()
export class WorkQueuesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly alerts: OwnerAlertsService,
    private readonly audit: CmsAuditService,
    private readonly scheduler: ServiceOrderScheduler,
  ) {}

  /**
   * BO3.3 "Check status now": asks the provider (outside any transaction) through the scheduler's own path, so a
   * definite answer settles the recharge exactly as an automatic poll would. Recorded in the audit log; the owner is
   * told when it settled the recharge.
   */
  async checkStatus(actor: CmsActor, orderId: string) {
    const outcome = await this.scheduler.checkNow(orderId);
    if (!outcome) {
      throw cmsError(
        ErrorCodes.CMS_MONEY_ACTION_RULE,
        HttpStatus.CONFLICT,
        'The system is checking this recharge right now. Try again in a minute.',
      );
    }
    const [order] = await this.dataSource.query(
      'SELECT status, round(amount * 100)::bigint AS paise FROM service_orders WHERE id = $1',
      [orderId],
    );
    // Settled means the order now matches the provider's answer; a definite answer can still leave it open (parked
    // because the wallet hold had ended the other way), and then nothing was settled.
    const settled =
      (outcome.answer === 'success' && order?.status === 'SUCCESS') ||
      (outcome.answer === 'failed' && order?.status === 'FAILED');
    if ((outcome.answer === 'success' || outcome.answer === 'failed') && !settled && order) {
      outcome.message = `${outcome.message} The recharge is still ${order.status}: it could not be settled automatically and needs reconciling by hand.`;
    }
    await this.dataSource.transaction(async (m) => {
      await this.audit.record(
        actor,
        {
          action: 'recharge.check_status',
          entityType: 'service_order',
          entityId: orderId,
          after: { ...outcome, status: order?.status },
        },
        m,
      );
      if (settled && order) {
        await this.alerts.add(m, actor, {
          kind: 'recharge.check_status',
          entityType: 'service_order',
          entityId: orderId,
          summary: `${actor.email} checked recharge ${orderId} (${formatPaise(order.paise)}) with the provider: ${order.status}. ${outcome.message}`,
        });
      }
    });
    return { ...outcome, status: order?.status ?? null };
  }

  /** Open recharges, oldest first, parked ones included. */
  async pendingRecharges(): Promise<{ items: PendingRecharge[]; truncated: boolean }> {
    const rows = await this.dataSource.query(
      `SELECT o.id, o."userId", u.phone, o."targetIdentifier" AS target, o.metadata->>'operatorId' AS operator,
              ${rupeesColumnToPaise('o.amount')} AS amount_paise, o.status, o."providerId", o."providerReferenceId",
              o."retryCount" >= $1 AS parked, o."failureReason", o."retryCount",
              ${isoText('o."nextRetryAt"', false)} AS next_retry_at, ${isoText('o."createdAt"', false)} AS created_at,
              floor(extract(epoch FROM now() - o."createdAt") / 60)::int AS age_minutes,
              (o.status IN ('PROCESSING', 'PENDING')
                AND (o."retryCount" >= $1 OR o."createdAt" <= now() - make_interval(mins => $3))) AS settleable,
              (SELECT a.id FROM cms_money_actions a
                WHERE a."targetType" = 'service_order' AND a."targetId" = o.id
                  AND a.status = 'pending_approval' AND a."expiresAt" > now()) AS open_request_id
         FROM service_orders o
         LEFT JOIN users u ON u.id::text = o."userId"
        WHERE o.status IN ('INITIATED', 'PROCESSING', 'PENDING')
        ORDER BY o."createdAt", o.id
        LIMIT $2`,
      [MAX_RETRIES, PENDING_QUEUE_CAP + 1, MANUAL_SETTLE_MIN_AGE_MINUTES],
    );
    return {
      truncated: rows.length > PENDING_QUEUE_CAP,
      items: rows.slice(0, PENDING_QUEUE_CAP).map((r: Record<string, any>) => ({
        id: r.id,
        userId: r.userId,
        phone: r.phone,
        target: r.target,
        operator: r.operator,
        amountPaise: toNumber(r.amount_paise),
        status: r.status,
        providerId: r.providerId,
        providerReferenceId: r.providerReferenceId,
        parked: r.parked,
        lastReason: r.failureReason,
        retryCount: r.retryCount,
        nextRetryAt: r.next_retry_at,
        createdAt: r.created_at,
        ageMinutes: r.age_minutes,
        openRequestId: r.open_request_id,
        settleable: r.settleable,
      })),
    };
  }

  /** Flagged top-ups: `open` (not reviewed yet, oldest first) or `reviewed` (newest review first). */
  async flaggedTopups(state: 'open' | 'reviewed', limit: number, rawCursor?: string): Promise<Page<FlaggedTopup>> {
    const cursor = decodeCursor(rawCursor);
    const p = new Params();
    const open = state === 'open';
    // Open: by creation (naive UTC column), oldest first. Reviewed: by review time (timestamptz), newest first.
    const sortCol = open ? `(t."createdAt" AT TIME ZONE 'UTC')` : 't."reviewedAt"';
    const where = [`t."reviewReason" IS NOT NULL`, open ? `t."reviewedAt" IS NULL` : `t."reviewedAt" IS NOT NULL`];
    if (cursor) {
      where.push(`(${sortCol}, t.id) ${open ? '>' : '<'} (${p.add(cursor.t)}::timestamptz, ${p.add(cursor.id)}::uuid)`);
    }
    const rows = await this.dataSource.query(
      `SELECT t.id, t."referenceId", t."userId", u.phone, t.amount, t.gateway::text AS gateway, t.status::text AS status,
              t."reviewReason", ${isoText('t."createdAt"', true)} AS created_at,
              ${isoText('t."reviewedAt"', false)} AS reviewed_at, c.email AS reviewed_by_email, t."reviewNote",
              to_char(${sortCol} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_t
         FROM wallet_topups t
         LEFT JOIN users u ON u.id = t."userId"
         LEFT JOIN cms_users c ON c.id = t."reviewedBy"
        WHERE ${where.join(' AND ')}
        ORDER BY ${sortCol} ${open ? 'ASC' : 'DESC'}, t.id ${open ? 'ASC' : 'DESC'}
        LIMIT ${p.add(limit + 1)}`,
      p.values,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((r: Record<string, any>) => ({
        id: r.id,
        referenceId: r.referenceId,
        userId: r.userId,
        phone: r.phone,
        amountPaise: toNumber(r.amount),
        gateway: r.gateway,
        status: r.status,
        reviewReason: r.reviewReason,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
        reviewedByEmail: r.reviewed_by_email,
        reviewNote: r.reviewNote,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor({ t: last.sort_t, id: last.id }) : null,
    };
  }

  /** Marks a flagged top-up as looked at, with a note. Once only; audited by the caller; the owner is told. */
  async reviewTopup(actor: CmsActor, id: string, note: string, m: EntityManager) {
    const changed = await m.query(
      `UPDATE wallet_topups SET "reviewedAt" = now(), "reviewedBy" = $2, "reviewNote" = $3
        WHERE id = $1 AND "reviewReason" IS NOT NULL AND "reviewedAt" IS NULL
        RETURNING id, "referenceId", amount, "reviewReason"`,
      [id, actor.id, note],
    );
    const row = changed[0]?.[0];
    if (!row) {
      const [existing] = await m.query(`SELECT "reviewReason", "reviewedAt" FROM wallet_topups WHERE id = $1`, [id]);
      if (!existing) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Top-up not found');
      throw cmsError(
        ErrorCodes.CMS_MONEY_ACTION_RULE,
        HttpStatus.CONFLICT,
        existing.reviewReason ? 'This top-up has already been reviewed.' : 'This top-up is not flagged for review.',
      );
    }
    await this.alerts.add(m, actor, {
      kind: 'topup.reviewed',
      entityType: 'topup',
      entityId: id,
      summary: `${actor.email} reviewed flagged top-up ${row.referenceId} (${formatPaise(row.amount)}): "${row.reviewReason}". Note: ${note}`,
    });
    return {
      result: { id, reviewed: true },
      entityId: id,
      before: { reviewReason: row.reviewReason, reviewedAt: null },
      after: { reviewNote: note },
    };
  }
}
