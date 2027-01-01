import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import {
  MONEY_ACTION_KINDS,
  MoneyActionKind,
  MoneyActionStatus,
  RechargeActionKind,
  REWARD_ACCOUNT_ACTION_KINDS,
  RewardAccountActionKind,
} from '@modules/database/entities/cms-money-action.entity';
import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { RewardAccountRefused, RewardAccountService } from '@modules/reward-account/reward-account.service';
import {
  MANUAL_SETTLE_MIN_AGE_MINUTES,
  ManualSettleRefused,
  ServiceOrderProcessor,
} from '@modules/service-order/service-order.processor';
import { HttpStatus, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ErrorCodes } from '@shared/constants/error-codes';
import { SERVICE_ORDER_SETTLED_EVENT } from '@shared/constants/events';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor, Params, toNumber } from './back-office-sql';
import type { Page } from './money-records.service';
import { OwnerAlertsService } from './owner-alerts.service';

/** An unapproved request lapses after this long; the maker can ask again. */
const EXPIRY_HOURS = 24;
const REWARD_ACCOUNT_TARGET = 'main';

export interface MoneyActionRequest {
  kind: MoneyActionKind;
  /** The recharge; not used for the rewards account. */
  targetId?: string;
  /** Rewards account only: how much to add or take out. A recharge has its own amount. */
  amountPaise?: number;
  /** Rewards account only: the bank transfer. Required when adding money. */
  bankReference?: string;
  reason: string;
  ticketRef?: string;
  providerReferenceId?: string;
  /** Chosen by the admin app when the form opens; the same key again returns the same request. */
  requestKey: string;
}

export interface MoneyActionView {
  id: string;
  kind: MoneyActionKind;
  targetType: string;
  targetId: string;
  amountPaise: number;
  reason: string;
  ticketRef: string | null;
  payload: Record<string, unknown>;
  makerId: string;
  makerEmail: string;
  checkerId: string | null;
  checkerEmail: string | null;
  /** `expired` is worked out from `expiresAt`, whatever the stored status says. */
  status: MoneyActionStatus;
  decisionNote: string | null;
  result: Record<string, unknown> | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

const ISO = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const SELECT_VIEW = `
  SELECT a.id, a.kind, a."targetType", a."targetId", a."amountPaise", a.reason, a."ticketRef", a.payload,
         a."makerId", a."makerEmail", a."checkerId", a."checkerEmail",
         CASE WHEN a.status = 'pending_approval' AND a."expiresAt" <= now() THEN 'expired' ELSE a.status END AS status,
         a."decisionNote", a.result, ${ISO('a."createdAt"')} AS "createdAt", ${ISO('a."expiresAt"')} AS "expiresAt",
         ${ISO('a."decidedAt"')} AS "decidedAt"
    FROM cms_money_actions a`;

/** What a request is about, once checked. */
interface ActionTarget {
  type: 'service_order' | 'reward_account';
  id: string;
  paise: number;
  payload: Record<string, unknown>;
}

const isRewardAccountKind = (kind: MoneyActionKind): kind is RewardAccountActionKind =>
  (REWARD_ACCOUNT_ACTION_KINDS as readonly string[]).includes(kind);

const RECHARGE_OUTCOME: Record<RechargeActionKind, ServiceOrderStatus.SUCCESS | ServiceOrderStatus.FAILED> = {
  recharge_force_success: ServiceOrderStatus.SUCCESS,
  recharge_force_failed: ServiceOrderStatus.FAILED,
};

function describe({ kind, targetId, amountPaise }: Pick<MoneyActionView, 'kind' | 'targetId' | 'amountPaise'>): string {
  const amount = formatPaise(amountPaise);
  switch (kind) {
    case 'recharge_force_success':
      return `mark recharge ${targetId} (${amount}) successful`;
    case 'recharge_force_failed':
      return `mark recharge ${targetId} (${amount}) failed`;
    case 'reward_account_fund':
      return `add ${amount} to the rewards account`;
    case 'reward_account_withdraw':
      return `take ${amount} out of the rewards account`;
  }
}

/**
 * Back office BO3.2 / BO3.4 (docs/plan-cms-back-office-lean.md, D1): manual money actions need two people. One CMS
 * admin asks; a different one approves, and only then does the money move.
 *
 * Invariants:
 * - Execution happens at most once: approval is a conditional UPDATE (`pending_approval`, not expired, checker ≠ maker)
 *   in the same transaction as the money movement, the audit row and the owner alert.
 * - Lock order inside that transaction: money-action row → wallet row → order row (the same wallet-then-order order
 *   as the scheduler's settle path, so the two can't deadlock), or money-action row → rewards account.
 * - A refused execution (order already settled, too little free reward money, lost a race) rolls everything back, then a
 *   second short transaction records the request as `failed` with the reason, audited and alerted. No money moved.
 * - No provider call happens here.
 */
@Injectable()
export class MoneyActionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: CmsAuditService,
    private readonly alerts: OwnerAlertsService,
    private readonly processor: ServiceOrderProcessor,
    private readonly rewardAccount: RewardAccountService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async request(actor: CmsActor, input: MoneyActionRequest): Promise<MoneyActionView> {
    if (!MONEY_ACTION_KINDS.includes(input.kind)) throw rule('That kind of money action is not available.');
    const replay = await this.byRequestKey(actor.id!, input.requestKey);
    if (replay) return this.sameRequestOrConflict(replay, input);

    return this.audit.audited(actor, 'money_action.request', 'money_action', async (m) => {
      const target = isRewardAccountKind(input.kind)
        ? await this.rewardAccountTarget(m, input)
        : await this.rechargeTarget(m, input);

      // A lapsed request no longer blocks a new one for the same target.
      await m.query(
        `UPDATE cms_money_actions SET status = 'expired'
          WHERE "targetType" = $1 AND "targetId" = $2 AND status = 'pending_approval'
            AND "expiresAt" <= now()`,
        [target.type, target.id],
      );
      const inserted = await m.query(
        `INSERT INTO cms_money_actions (kind, "targetType", "targetId", "amountPaise", reason, "ticketRef", payload,
                                        "requestKey", "makerId", "makerEmail", "expiresAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, now() + interval '${EXPIRY_HOURS} hours')
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          input.kind,
          target.type,
          target.id,
          target.paise,
          input.reason,
          input.ticketRef ?? null,
          JSON.stringify(target.payload),
          input.requestKey,
          actor.id,
          actor.email ?? 'unknown',
        ],
      );
      if (!inserted.length) {
        // Either a concurrent duplicate of this very request, or someone else's open request for the same target.
        const twin = await this.byRequestKey(actor.id!, input.requestKey, m);
        if (twin) return { result: this.sameRequestOrConflict(twin, input), entityId: twin.id };
        throw rule(
          `There is already a request waiting for approval on ${target.type === 'reward_account' ? 'the rewards account' : 'this recharge'}.`,
        );
      }

      const view = (await this.byId(inserted[0].id, m))!;
      await this.alerts.add(m, actor, {
        kind: 'money_action.requested',
        severity: 'warning',
        entityType: 'money_action',
        entityId: view.id,
        summary: `${actor.email} asks to ${describe(view)}. Reason: ${view.reason}`,
      });
      return { result: view, entityId: view.id, after: auditShape(view) };
    });
  }

  async approve(actor: CmsActor, id: string, note?: string): Promise<MoneyActionView> {
    try {
      const done = await this.audit.audited(actor, 'money_action.approve', 'money_action', async (m) => {
        const claimed = await m.query(
          `UPDATE cms_money_actions
              SET status = 'executed', "checkerId" = $2, "checkerEmail" = $3, "decisionNote" = $4, "decidedAt" = now()
            WHERE id = $1 AND status = 'pending_approval' AND "expiresAt" > now() AND "makerId" <> $2
            RETURNING id`,
          [id, actor.id, actor.email, note ?? null],
        );
        if (!claimed[0]?.length) throw await this.whyNotOpen(id, actor, m);

        const action = (await this.byId(id, m))!;
        const result = await this.execute(m, action);
        await m.query(`UPDATE cms_money_actions SET result = $2::jsonb WHERE id = $1`, [id, JSON.stringify(result)]);
        await this.alerts.add(m, actor, {
          kind: 'money_action.executed',
          severity: 'warning',
          entityType: 'money_action',
          entityId: id,
          summary: `${actor.email} approved ${action.makerEmail}'s request to ${describe(action)}. Done.`,
        });
        const view = (await this.byId(id, m))!;
        return { result: view, entityId: id, before: { status: 'pending_approval' }, after: auditShape(view) };
      });
      // Only now that everything has committed: the customer is told the result.
      if (!isRewardAccountKind(done.kind)) {
        this.eventEmitter.emit(SERVICE_ORDER_SETTLED_EVENT, { orderId: done.targetId });
      }
      return done;
    } catch (error) {
      if (!(error instanceof ManualSettleRefused || error instanceof RewardAccountRefused)) throw error;
      return this.recordFailure(actor, id, error.message, note);
    }
  }

  async reject(actor: CmsActor, id: string, note: string): Promise<MoneyActionView> {
    return this.decide(actor, id, 'rejected', note);
  }

  /** The maker withdraws their own request. */
  async cancel(actor: CmsActor, id: string): Promise<MoneyActionView> {
    return this.decide(actor, id, 'cancelled', null);
  }

  async list(
    filters: { status?: MoneyActionStatus; makerId?: string; targetId?: string },
    limit: number,
    rawCursor?: string,
  ): Promise<Page<MoneyActionView>> {
    const cursor = decodeCursor(rawCursor);
    const p = new Params();
    const where: string[] = [];
    if (filters.status === 'pending_approval') where.push(`a.status = 'pending_approval' AND a."expiresAt" > now()`);
    else if (filters.status === 'expired') {
      where.push(`(a.status = 'expired' OR (a.status = 'pending_approval' AND a."expiresAt" <= now()))`);
    } else if (filters.status) where.push(`a.status = ${p.add(filters.status)}`);
    if (filters.makerId) where.push(`a."makerId" = ${p.add(filters.makerId)}::uuid`);
    if (filters.targetId) where.push(`a."targetId" = ${p.add(filters.targetId)}`);
    if (cursor) where.push(`(a."createdAt", a.id) < (${p.add(cursor.t)}::timestamptz, ${p.add(cursor.id)}::uuid)`);
    const rows = await this.dataSource.query(
      `${SELECT_VIEW} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${p.add(limit + 1)}`,
      p.values,
    );
    const items = rows.slice(0, limit).map(toView);
    const last = items[items.length - 1];
    return { items, nextCursor: rows.length > limit && last ? encodeCursor({ t: last.createdAt, id: last.id }) : null };
  }

  async get(id: string): Promise<MoneyActionView> {
    const view = await this.byId(id);
    if (!view) throw notFound();
    return view;
  }

  private async rechargeTarget(m: EntityManager, input: MoneyActionRequest): Promise<ActionTarget> {
    const [order] = await m.query(
      `SELECT id, status, round(amount * 100)::bigint AS paise,
              ("needsReviewAt" IS NOT NULL OR "createdAt" <= now() - make_interval(mins => $2)) AS settleable
         FROM service_orders WHERE id = $1`,
      [input.targetId, MANUAL_SETTLE_MIN_AGE_MINUTES],
    );
    if (!order) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Recharge not found');
    if (![ServiceOrderStatus.PROCESSING, ServiceOrderStatus.PENDING].includes(order.status)) {
      throw rule(`This recharge is ${order.status}; only a processing or pending recharge can be settled by hand.`);
    }
    // Settling while the first provider call may still be in flight could pay twice or debit wrongly (see the
    // processor's settleManually, which checks again at approval).
    if (!order.settleable) {
      throw rule(
        `The system is still working on this recharge. Ask again once it is parked or ${MANUAL_SETTLE_MIN_AGE_MINUTES} minutes old.`,
      );
    }
    const payload = input.providerReferenceId ? { providerReferenceId: input.providerReferenceId } : {};
    return { type: 'service_order', id: order.id, paise: order.paise, payload };
  }

  /** Checked again at approval, when it counts; here it saves asking for something that can't work. */
  private async rewardAccountTarget(m: EntityManager, input: MoneyActionRequest): Promise<ActionTarget> {
    const { kind, amountPaise } = input;
    const bankReference = toBankReference(input.bankReference);
    if (!amountPaise) throw rule('Enter the amount.');
    if (kind === 'reward_account_fund') {
      if (!bankReference) throw rule('Enter the reference of the bank transfer.');
      if (await this.rewardAccount.isReferenceUsed(bankReference, m)) {
        throw rule(`The bank transfer ${bankReference} was already added.`);
      }
    } else {
      const free = await this.rewardAccount.freePaise(m);
      if (amountPaise > free) throw rule(`Only ${formatPaise(free)} is free to take out.`);
    }
    return { type: 'reward_account', id: REWARD_ACCOUNT_TARGET, paise: amountPaise, payload: { bankReference } };
  }

  /** Moves the money. Returns what happened, for the record. */
  private async execute(m: EntityManager, action: MoneyActionView): Promise<Record<string, unknown>> {
    const { kind, reason, payload } = action;
    if (!isRewardAccountKind(kind)) {
      const settled = await this.processor.settleManually(
        action.targetId,
        RECHARGE_OUTCOME[kind],
        { reason, providerReferenceId: payload.providerReferenceId as string | undefined },
        m,
      );
      return { orderStatusBefore: settled.previousStatus, holdApplied: settled.holdApplied };
    }
    const bankReference = payload.bankReference as string | null;
    const movement = { moneyActionId: action.id, amountPaise: action.amountPaise, note: reason };
    if (kind === 'reward_account_fund') {
      await this.rewardAccount.addMoney(m, { ...movement, bankReference: bankReference! });
    } else {
      await this.rewardAccount.withdraw(m, { ...movement, bankReference });
    }
    return { freeAfterPaise: await this.rewardAccount.freePaise(m) };
  }

  private async decide(
    actor: CmsActor,
    id: string,
    status: 'rejected' | 'cancelled',
    note: string | null,
  ): Promise<MoneyActionView> {
    return this.audit.audited(
      actor,
      `money_action.${status === 'rejected' ? 'reject' : 'cancel'}`,
      'money_action',
      async (m) => {
        // Reject: anyone but the maker. Cancel: only the maker.
        const who = status === 'rejected' ? `"makerId" <> $2` : `"makerId" = $2`;
        const changed = await m.query(
          `UPDATE cms_money_actions
            SET status = $3, "checkerId" = $2, "checkerEmail" = $4, "decisionNote" = $5, "decidedAt" = now()
          WHERE id = $1 AND status = 'pending_approval' AND "expiresAt" > now() AND ${who}
          RETURNING id`,
          [id, actor.id, status, actor.email, note],
        );
        if (!changed[0]?.length) throw await this.whyNotOpen(id, actor, m, status === 'cancelled');
        const view = (await this.byId(id, m))!;
        await this.alerts.add(m, actor, {
          kind: `money_action.${status}`,
          entityType: 'money_action',
          entityId: id,
          summary:
            status === 'rejected'
              ? `${actor.email} rejected ${view.makerEmail}'s request to ${describe(view)}. Note: ${note}`
              : `${actor.email} withdrew their request to ${describe(view)}.`,
        });
        return { result: view, entityId: id, before: { status: 'pending_approval' }, after: auditShape(view) };
      },
    );
  }

  /** After a refused execution rolled back: record the request as failed (if still open), audited and alerted. */
  private async recordFailure(actor: CmsActor, id: string, message: string, note?: string): Promise<MoneyActionView> {
    try {
      return await this.recordFailureOnce(actor, id, message, note);
    } catch (error) {
      // Another approver already recorded the outcome; theirs stands, and no second audit row or alert is written.
      if (error instanceof AlreadyDecided) return this.get(id);
      throw error;
    }
  }

  private async recordFailureOnce(actor: CmsActor, id: string, message: string, note?: string) {
    return this.audit.audited(actor, 'money_action.failed', 'money_action', async (m) => {
      const updated = await m.query(
        `UPDATE cms_money_actions
            SET status = 'failed', "checkerId" = $2, "checkerEmail" = $3, "decisionNote" = $4, "decidedAt" = now(),
                result = $5::jsonb
          WHERE id = $1 AND status = 'pending_approval'
          RETURNING id`,
        [id, actor.id, actor.email, note ?? null, JSON.stringify({ error: message })],
      );
      if (!updated[0]?.length) throw new AlreadyDecided();
      const view = (await this.byId(id, m))!;
      await this.alerts.add(m, actor, {
        kind: 'money_action.failed',
        severity: 'error',
        entityType: 'money_action',
        entityId: id,
        summary: `${actor.email} approved ${view.makerEmail}'s request to ${describe(view)}, but it could not run: ${message}`,
      });
      return { result: view, entityId: id, before: { status: 'pending_approval' }, after: auditShape(view) };
    });
  }

  /** The specific reason a decision found no open request it may act on. */
  private async whyNotOpen(id: string, actor: CmsActor, m: EntityManager, cancelling = false) {
    const view = await this.byId(id, m);
    if (!view) return notFound();
    if (view.status !== 'pending_approval') return rule(`This request is already ${view.status.replace('_', ' ')}.`);
    if (cancelling) return forbidden('Only the person who asked can withdraw a request.');
    if (view.makerId === actor.id) return forbidden('A second person must approve or reject this; you asked for it.');
    return rule('This request can no longer be decided.');
  }

  private sameRequestOrConflict(existing: MoneyActionView, input: MoneyActionRequest): MoneyActionView {
    const isSame = isRewardAccountKind(input.kind)
      ? existing.amountPaise === input.amountPaise &&
        existing.payload.bankReference === toBankReference(input.bankReference)
      : existing.targetId === input.targetId;
    if (existing.kind !== input.kind || !isSame) {
      throw rule('This request key was already used for a different request.');
    }
    return existing;
  }

  private async byRequestKey(makerId: string, requestKey: string, m?: EntityManager) {
    const rows = await (m ?? this.dataSource).query(`${SELECT_VIEW} WHERE a."makerId" = $1 AND a."requestKey" = $2`, [
      makerId,
      requestKey,
    ]);
    return rows[0] ? toView(rows[0]) : null;
  }

  private async byId(id: string, m?: EntityManager): Promise<MoneyActionView | null> {
    const rows = await (m ?? this.dataSource).query(`${SELECT_VIEW} WHERE a.id = $1`, [id]);
    return rows[0] ? toView(rows[0]) : null;
  }
}

/** One transfer, one spelling: otherwise it could be added twice. */
const toBankReference = (text?: string): string | null => text?.replace(/\s+/g, '').toUpperCase() || null;

class AlreadyDecided extends Error {}

function toView(row: Record<string, any>): MoneyActionView {
  return { ...row, amountPaise: toNumber(row.amountPaise) } as MoneyActionView;
}

const auditShape = (v: MoneyActionView) => ({
  kind: v.kind,
  targetId: v.targetId,
  amountPaise: v.amountPaise,
  status: v.status,
  reason: v.reason,
  ticketRef: v.ticketRef,
  makerEmail: v.makerEmail,
  checkerEmail: v.checkerEmail,
  decisionNote: v.decisionNote,
  result: v.result,
});

const rule = (message: string) => cmsError(ErrorCodes.CMS_MONEY_ACTION_RULE, HttpStatus.CONFLICT, message);
const forbidden = (message: string) => cmsError(ErrorCodes.CMS_FORBIDDEN, HttpStatus.FORBIDDEN, message);
const notFound = () => cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Request not found');
