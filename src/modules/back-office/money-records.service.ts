import { cmsError } from '@modules/cms/cms-errors';
import { ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { DataSource } from 'typeorm';
import {
  asUtc,
  Cursor,
  cursorUtc,
  decodeCursor,
  encodeCursor,
  isoText,
  istDayEndUtc,
  istDayStartUtc,
  ListQuery,
  NumberedPage,
  numberedPage,
  PageRequest,
  Params,
  rupeesColumnToPaise,
  rupeesToPaiseFilter,
  toNumber,
  utcParam,
} from './back-office-sql';

/** One status vocabulary for both kinds; each maps to the kind's own statuses. */
export enum MoneyOutcome {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
  REFUNDED = 'refunded',
  EXPIRED = 'expired',
}

const TOPUP_STATUSES: Record<MoneyOutcome, PaymentStatus[]> = {
  [MoneyOutcome.PENDING]: [PaymentStatus.PENDING],
  [MoneyOutcome.SUCCESS]: [PaymentStatus.SUCCESS],
  [MoneyOutcome.FAILED]: [PaymentStatus.FAILED],
  [MoneyOutcome.REFUNDED]: [PaymentStatus.REFUNDED],
  [MoneyOutcome.EXPIRED]: [PaymentStatus.EXPIRED],
};

const RECHARGE_STATUSES: Record<MoneyOutcome, ServiceOrderStatus[]> = {
  [MoneyOutcome.PENDING]: [ServiceOrderStatus.INITIATED, ServiceOrderStatus.PROCESSING, ServiceOrderStatus.PENDING],
  [MoneyOutcome.SUCCESS]: [ServiceOrderStatus.SUCCESS],
  [MoneyOutcome.FAILED]: [ServiceOrderStatus.FAILED],
  [MoneyOutcome.REFUNDED]: [],
  [MoneyOutcome.EXPIRED]: [],
};

export type MoneyRecordKind = 'topup' | 'recharge';

export interface TransactionFilters {
  kind?: MoneyRecordKind;
  outcome?: MoneyOutcome;
  /** IST calendar days, inclusive. */
  from?: string;
  to?: string;
  userId?: string;
  gateway?: PaymentGateway;
  provider?: string;
  minRupees?: number;
  maxRupees?: number;
  flaggedOnly?: boolean;
}

export interface LedgerFilters {
  from?: string;
  to?: string;
  userId?: string;
  walletId?: string;
  type?: LedgerEntryType;
  reference?: string;
}

export interface TransactionRow {
  kind: MoneyRecordKind;
  id: string;
  userId: string;
  phone: string | null;
  amountPaise: number;
  status: string;
  outcome: MoneyOutcome;
  /** Gateway for a top-up, provider for a recharge. */
  channel: string | null;
  /** Our reference: the top-up's referenceId, or the order's wallet transaction reference. */
  reference: string | null;
  /** The other side's reference: gateway payment id, or the provider's reference. */
  externalReference: string | null;
  /** Recharge target (mobile number) and operator; empty for top-ups. */
  target: string | null;
  operator: string | null;
  reviewReason: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface LedgerRow {
  id: string;
  walletId: string;
  userId: string;
  phone: string | null;
  type: LedgerEntryType;
  amountPaise: number;
  balanceAfterPaise: number;
  referenceId: string;
  notes: string | null;
  createdAt: string;
}

/** Where a list starts: after a cursor, or everything up to a moment (UTC text, inclusive). */
interface ListStart {
  cursor?: Cursor;
  asOfUtc?: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const MAX_PAGE = 100;
export const EXPORT_ROW_CAP = 50_000;

/**
 * Read-only views of customer money for the CMS (BO1): top-ups and recharges in one list, and the wallet ledger.
 * Raw SQL, newest first by exact time then id. Two ways to page: numbered pages for people (fixed to a moment, so new
 * rows don't shift them) and keyset cursors for reading straight through. Amounts are always integer paise; recharge rupees are converted in SQL.
 */
@Injectable()
export class MoneyRecordsService {
  constructor(private readonly dataSource: DataSource) {}

  async transactions(filters: TransactionFilters, limit: number, rawCursor?: string): Promise<Page<TransactionRow>> {
    const query = this.transactionQuery(filters, { cursor: decodeCursor(rawCursor) });
    if (!query) return { items: [], nextCursor: null };
    const take = Math.min(limit, EXPORT_ROW_CAP);
    const rows: Record<string, unknown>[] = await this.dataSource.query(query.rows(take + 1), query.values);
    return this.page(rows, take, (row) => this.toTransaction(row));
  }

  transactionsPage(filters: TransactionFilters, request: PageRequest): Promise<NumberedPage<TransactionRow>> {
    return numberedPage(
      this.dataSource,
      request,
      (asOfUtc) => this.transactionQuery(filters, { asOfUtc }),
      (row) => this.toTransaction(row),
    );
  }

  private transactionQuery(filters: TransactionFilters, start: ListStart): ListQuery | null {
    const params = new Params();
    const parts = [this.topupSelect(filters, params, start), this.rechargeSelect(filters, params, start)].filter(
      (part) => part !== null,
    );
    if (parts.length === 0) return null;
    return {
      values: params.values,
      // Each kind is cut to size on its own createdAt index before the two are merged.
      rows: (take, offset = 0) => `
        SELECT * FROM (${parts.map((p) => `(${p.sql} ORDER BY ${p.order} LIMIT ${offset + take})`).join(' UNION ALL ')}) rows
        ORDER BY sort_at DESC, sort_id DESC
        LIMIT ${take} OFFSET ${offset}`,
      count: (cap) => `
        SELECT count(*) FROM (
          SELECT 1 FROM (${parts.map((p) => `(${p.sql} LIMIT ${cap})`).join(' UNION ALL ')}) rows LIMIT ${cap}
        ) counted`,
    };
  }

  async ledger(filters: LedgerFilters, limit: number, rawCursor?: string): Promise<Page<LedgerRow>> {
    const query = this.ledgerQuery(filters, { cursor: decodeCursor(rawCursor) });
    const take = Math.min(limit, EXPORT_ROW_CAP);
    const rows: Record<string, unknown>[] = await this.dataSource.query(query.rows(take + 1), query.values);
    return this.page(rows, take, (row) => this.toLedger(row));
  }

  ledgerPage(filters: LedgerFilters, request: PageRequest): Promise<NumberedPage<LedgerRow>> {
    return numberedPage(
      this.dataSource,
      request,
      (asOfUtc) => this.ledgerQuery(filters, { asOfUtc }),
      (row) => this.toLedger(row),
    );
  }

  private ledgerQuery(filters: LedgerFilters, start: ListStart): ListQuery {
    const params = new Params();
    const where: string[] = [];
    this.dateRange(where, params, 'l."createdAt"', true, filters);
    if (filters.userId) where.push(`w."userId" = ${params.add(filters.userId)}`);
    if (filters.walletId) where.push(`l."walletId" = ${params.add(filters.walletId)}`);
    if (filters.type) where.push(`l.type = ${params.add(filters.type)}`);
    if (filters.reference) where.push(`l."referenceId" = ${params.add(filters.reference)}`);
    this.startAt(where, params, 'l."createdAt"', 'l.id::text', true, start);

    const from = `FROM wallet_ledger l JOIN wallets w ON w.id = l."walletId"`;
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return {
      values: params.values,
      rows: (take, offset = 0) => `
       SELECT l.id::text AS id, l."walletId"::text AS wallet_id, w."userId"::text AS user_id, u.phone,
              l.type, l.amount, l."balanceAfter" AS balance_after, l."referenceId" AS reference_id, l.notes,
              ${isoText('l."createdAt"', true)} AS created_at, ${asUtc('l."createdAt"', true)} AS sort_at,
              l.id::text AS sort_id
         ${from}
         LEFT JOIN users u ON u.id = w."userId"
        ${filter}
        ORDER BY l."createdAt" DESC, l.id DESC
        LIMIT ${take} OFFSET ${offset}`,
      count: (cap) => `SELECT count(*) FROM (SELECT 1 ${from} ${filter} LIMIT ${cap}) counted`,
    };
  }

  private toLedger(row: Record<string, unknown>): LedgerRow {
    return {
      id: String(row.id),
      walletId: String(row.wallet_id),
      userId: String(row.user_id),
      phone: (row.phone as string) ?? null,
      type: row.type as LedgerEntryType,
      amountPaise: toNumber(row.amount),
      balanceAfterPaise: toNumber(row.balance_after),
      referenceId: String(row.reference_id),
      notes: (row.notes as string) ?? null,
      createdAt: String(row.created_at),
    };
  }

  /**
   * One top-up with its webhook events and the wallet entries it caused. The raw gateway response is left out on
   * purpose, as in the app API (it can hold checkout session data).
   */
  async topupDetail(id: string) {
    const [topup] = await this.dataSource.query(
      `SELECT t.id::text AS id, t."referenceId" AS reference_id, t."userId"::text AS user_id, u.phone, t.amount,
              t.currency, t.gateway, t."gatewayOrderId" AS gateway_order_id, t."gatewayPaymentId" AS gateway_payment_id,
              t.status, t."reviewReason" AS review_reason,
              ${isoText('t."createdAt"', true)} AS created_at, ${isoText('t."updatedAt"', true)} AS updated_at
         FROM wallet_topups t LEFT JOIN users u ON u.id = t."userId"
        WHERE t.id::text = $1`,
      [id],
    );
    if (!topup) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Top-up not found');
    const events = topup.gateway_order_id
      ? await this.dataSource.query(
          `SELECT id::text AS id, "eventId" AS event_id, status, "gatewayPaymentId" AS gateway_payment_id,
                  ${isoText('"receivedAt"', false)} AS received_at, ${isoText('"processedAt"', false)} AS processed_at
             FROM payment_webhook_events WHERE gateway = $1 AND "gatewayOrderId" = $2 ORDER BY "receivedAt"`,
          [topup.gateway, topup.gateway_order_id],
        )
      : [];
    return {
      id: topup.id,
      referenceId: topup.reference_id,
      userId: topup.user_id,
      phone: topup.phone ?? null,
      amountPaise: toNumber(topup.amount),
      currency: topup.currency,
      gateway: topup.gateway,
      gatewayOrderId: topup.gateway_order_id,
      gatewayPaymentId: topup.gateway_payment_id,
      status: topup.status,
      reviewReason: topup.review_reason,
      createdAt: topup.created_at,
      updatedAt: topup.updated_at,
      webhookEvents: events.map((e: Record<string, unknown>) => ({
        id: e.id,
        eventId: e.event_id,
        status: e.status,
        gatewayPaymentId: e.gateway_payment_id,
        receivedAt: e.received_at,
        processedAt: e.processed_at,
      })),
      // A credited top-up's wallet transaction uses the top-up id as its reference (PaymentsService).
      ledger: (await this.ledger({ reference: topup.id }, 20)).items,
    };
  }

  /** One recharge order with the provider's raw answer and its hold/confirm/release entries. */
  async rechargeDetail(id: string) {
    const [order] = await this.dataSource.query(
      `SELECT o.id, o."userId"::text AS user_id, u.phone, o."serviceType" AS service_type, o.status,
              o."targetIdentifier" AS target, o.amount, o."providerId" AS provider_id,
              o."providerReferenceId" AS provider_reference_id, o."transactionId" AS transaction_id,
              o."failureReason" AS failure_reason, o."retryCount" AS retry_count, o."providerRaw" AS provider_raw,
              o.metadata, ${isoText('o."createdAt"', false)} AS created_at,
              ${isoText('o."completedAt"', false)} AS completed_at, ${isoText('o."nextRetryAt"', false)} AS next_retry_at
         FROM service_orders o LEFT JOIN users u ON u.id = o."userId"
        WHERE o.id = $1`,
      [id],
    );
    if (!order) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Recharge not found');
    const [amount] = await this.dataSource.query(`SELECT ${rupeesColumnToPaise('$1::numeric')} AS paise`, [
      order.amount,
    ]);
    return {
      id: order.id,
      userId: order.user_id,
      phone: order.phone ?? null,
      serviceType: order.service_type,
      status: order.status,
      target: order.target,
      operator: order.metadata?.operatorId ?? null,
      amountPaise: toNumber(amount.paise),
      providerId: order.provider_id,
      providerReferenceId: order.provider_reference_id,
      transactionReference: order.transaction_id,
      failureReason: order.failure_reason,
      retryCount: order.retry_count,
      providerRaw: order.provider_raw,
      metadata: order.metadata,
      createdAt: order.created_at,
      completedAt: order.completed_at,
      nextRetryAt: order.next_retry_at,
      // Hold, confirm and release entries all carry the wallet transaction reference (WalletService).
      ledger: (await this.ledger({ reference: order.transaction_id }, 20)).items,
    };
  }

  private topupSelect(f: TransactionFilters, params: Params, start: ListStart): { sql: string; order: string } | null {
    if (f.kind === 'recharge' || f.provider) return null;
    const where: string[] = [];
    if (f.outcome) {
      const statuses = TOPUP_STATUSES[f.outcome];
      if (statuses.length === 0) return null;
      where.push(`t.status::text = ANY(${params.add(statuses)})`);
    }
    this.dateRange(where, params, 't."createdAt"', true, f);
    if (f.userId) where.push(`t."userId"::text = ${params.add(f.userId)}`);
    if (f.gateway) where.push(`t.gateway = ${params.add(f.gateway)}`);
    if (f.minRupees !== undefined) where.push(`t.amount >= ${params.add(rupeesToPaiseFilter(f.minRupees))}`);
    if (f.maxRupees !== undefined) where.push(`t.amount <= ${params.add(rupeesToPaiseFilter(f.maxRupees))}`);
    if (f.flaggedOnly) where.push(`t."reviewReason" IS NOT NULL`);
    this.startAt(where, params, 't."createdAt"', 't.id::text', true, start);
    const sql = `SELECT 'topup' AS kind, t.id::text AS id, t."userId"::text AS user_id, u.phone, t.amount AS amount_paise,
                   t.status::text AS status, t.gateway::text AS channel, t."referenceId" AS reference,
                   t."gatewayPaymentId" AS external_reference, NULL AS target, NULL AS operator,
                   t."reviewReason" AS review_reason, NULL AS failure_reason,
                   ${isoText('t."createdAt"', true)} AS created_at, ${asUtc('t."createdAt"', true)} AS sort_at,
                   t.id::text AS sort_id
              FROM wallet_topups t LEFT JOIN users u ON u.id = t."userId"
             ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
    // The bare column, not `sort_at`: the same order, but only the column can use the index.
    return { sql, order: 't."createdAt" DESC, t.id::text DESC' };
  }

  private rechargeSelect(
    f: TransactionFilters,
    params: Params,
    start: ListStart,
  ): { sql: string; order: string } | null {
    if (f.kind === 'topup' || f.gateway || f.flaggedOnly) return null;
    const where: string[] = [];
    if (f.outcome) {
      const statuses = RECHARGE_STATUSES[f.outcome];
      if (statuses.length === 0) return null;
      where.push(`o.status::text = ANY(${params.add(statuses)})`);
    }
    this.dateRange(where, params, 'o."createdAt"', false, f);
    if (f.userId) where.push(`o."userId" = ${params.add(f.userId)}`);
    if (f.provider) where.push(`o."providerId" = ${params.add(f.provider)}`);
    const paise = rupeesColumnToPaise('o.amount');
    if (f.minRupees !== undefined) where.push(`${paise} >= ${params.add(rupeesToPaiseFilter(f.minRupees))}`);
    if (f.maxRupees !== undefined) where.push(`${paise} <= ${params.add(rupeesToPaiseFilter(f.maxRupees))}`);
    this.startAt(where, params, 'o."createdAt"', 'o.id', false, start);
    const sql = `SELECT 'recharge' AS kind, o.id, o."userId"::text AS user_id, u.phone, ${paise} AS amount_paise,
                   o.status::text AS status, o."providerId" AS channel, o."transactionId" AS reference,
                   o."providerReferenceId" AS external_reference, o."targetIdentifier" AS target,
                   o.metadata->>'operatorId' AS operator, NULL AS review_reason, o."failureReason" AS failure_reason,
                   ${isoText('o."createdAt"', false)} AS created_at, o."createdAt" AS sort_at, o.id AS sort_id
              FROM service_orders o LEFT JOIN users u ON u.id = o."userId"
             ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
    return { sql, order: 'o."createdAt" DESC, o.id DESC' };
  }

  private dateRange(
    where: string[],
    params: Params,
    column: string,
    naive: boolean,
    f: { from?: string; to?: string },
  ) {
    if (f.from) where.push(`${column} >= ${utcParam(params.add(istDayStartUtc(f.from)), naive)}`);
    if (f.to) where.push(`${column} < ${utcParam(params.add(istDayEndUtc(f.to)), naive)}`);
  }

  /** Rows strictly older than the cursor (same time: smaller id, matching the ORDER BY), or no newer than `asOfUtc`. */
  private startAt(
    where: string[],
    params: Params,
    timeCol: string,
    idCol: string,
    naive: boolean,
    { cursor, asOfUtc }: ListStart,
  ) {
    if (asOfUtc) where.push(`${timeCol} <= ${utcParam(params.add(asOfUtc), naive)}`);
    if (!cursor) return;
    const t = utcParam(params.add(cursorUtc(cursor)), naive);
    const id = params.add(cursor.id);
    where.push(`(${timeCol} < ${t} OR (${timeCol} = ${t} AND ${idCol} < ${id}))`);
  }

  private page<T>(rows: Record<string, unknown>[], take: number, map: (row: Record<string, unknown>) => T): Page<T> {
    const more = rows.length > take;
    const slice = more ? rows.slice(0, take) : rows;
    const last = slice[slice.length - 1];
    return {
      items: slice.map(map),
      nextCursor: more && last ? encodeCursor({ t: String(last.created_at), id: String(last.sort_id) }) : null,
    };
  }

  private toTransaction(row: Record<string, unknown>): TransactionRow {
    const kind = row.kind as MoneyRecordKind;
    const status = String(row.status);
    return {
      kind,
      id: String(row.id),
      userId: String(row.user_id),
      phone: (row.phone as string) ?? null,
      amountPaise: toNumber(row.amount_paise),
      status,
      outcome: outcomeOf(kind, status),
      channel: (row.channel as string) ?? null,
      reference: (row.reference as string) ?? null,
      externalReference: (row.external_reference as string) ?? null,
      target: (row.target as string) ?? null,
      operator: (row.operator as string) ?? null,
      reviewReason: (row.review_reason as string) ?? null,
      failureReason: (row.failure_reason as string) ?? null,
      createdAt: String(row.created_at),
    };
  }
}

export function outcomeOf(kind: MoneyRecordKind, status: string): MoneyOutcome {
  const table = kind === 'topup' ? TOPUP_STATUSES : RECHARGE_STATUSES;
  const found = (Object.keys(table) as MoneyOutcome[]).find((o) => (table[o] as string[]).includes(status));
  return found ?? MoneyOutcome.PENDING;
}
