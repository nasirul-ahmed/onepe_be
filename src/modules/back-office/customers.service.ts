import type { CmsActor } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import { SessionRevokeReason, UserSession } from '@modules/database/entities/user-session.entity';
import { User } from '@modules/database/entities/user.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { UserStatus } from '@shared/enums/user-enums';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import {
  Cursor,
  cursorUtc,
  decodeCursor,
  encodeCursor,
  isoText,
  ListQuery,
  NumberedPage,
  numberedPage,
  PageRequest,
  Params,
  toNumber,
  utcParam,
} from './back-office-sql';
import { MoneyRecordsService } from './money-records.service';
import { OwnerAlertsService } from './owner-alerts.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SearchHit {
  kind: 'customer' | 'topup' | 'recharge' | 'ledger';
  id: string;
  userId: string | null;
  phone: string | null;
  /** Which field matched, for the result list. */
  matched: string;
}

export interface CustomerListItem {
  id: string;
  phone: string | null;
  name: string | null;
  status: UserStatus;
  balancePaise: number;
  heldPaise: number;
  createdAt: string;
}

export interface CustomerFilters {
  status?: UserStatus;
  phone?: string;
}

const toListItem = (r: Record<string, unknown>): CustomerListItem => ({
  id: String(r.id),
  phone: (r.phone as string) ?? null,
  name: fullName(r.first_name, r.last_name),
  status: r.status as UserStatus,
  balancePaise: toNumber(r.balance),
  heldPaise: toNumber(r.held),
  createdAt: String(r.created_at),
});

export type CustomerAction = 'suspend' | 'unsuspend' | 'revoke_sessions';

/**
 * Customer lookup for the CMS (BO1): search by phone or any money reference, list, one customer's full picture, and
 * the account actions staff need (suspend, sign out everywhere). Phone numbers are shown in full to every CMS role
 * (owner decision D5, 2026-12-25).
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly records: MoneyRecordsService,
    private readonly alerts: OwnerAlertsService,
  ) {}

  /**
   * Exact matches only, on indexed columns: phone (10 digits, 91 + 10 digits, or +91…), user id, top-up id, our
   * references, gateway order and payment ids, recharge order id and the provider's reference.
   */
  async search(rawQuery: string): Promise<SearchHit[]> {
    const q = rawQuery.trim();
    if (q.length < 3) return [];
    const hits: SearchHit[] = [];
    const phone = normalisePhone(q);

    if (phone) {
      const users = await this.dataSource.query(`SELECT id::text AS id, phone FROM users WHERE phone = $1`, [phone]);
      for (const u of users) hits.push({ kind: 'customer', id: u.id, userId: u.id, phone: u.phone, matched: 'phone' });
    }
    if (UUID_RE.test(q)) {
      const users = await this.dataSource.query(`SELECT id::text AS id, phone FROM users WHERE id = $1`, [q]);
      for (const u of users)
        hits.push({ kind: 'customer', id: u.id, userId: u.id, phone: u.phone, matched: 'user id' });
    }

    const topups = await this.dataSource.query(
      `SELECT t.id::text AS id, t."userId"::text AS user_id, u.phone,
              CASE WHEN t."referenceId" = $1 THEN 'top-up reference'
                   WHEN t."gatewayOrderId" = $1 THEN 'gateway order id'
                   WHEN t."gatewayPaymentId" = $1 THEN 'gateway payment id'
                   ELSE 'top-up id' END AS matched
         FROM wallet_topups t LEFT JOIN users u ON u.id = t."userId"
        WHERE t."referenceId" = $1 OR t."gatewayOrderId" = $1 OR t."gatewayPaymentId" = $1
           ${UUID_RE.test(q) ? 'OR t.id = $1::uuid' : ''}
        LIMIT 20`,
      [q],
    );
    for (const t of topups)
      hits.push({ kind: 'topup', id: t.id, userId: t.user_id, phone: t.phone, matched: t.matched });

    const orders = await this.dataSource.query(
      `SELECT o.id, o."userId"::text AS user_id, u.phone,
              CASE WHEN o.id = $1 THEN 'recharge id'
                   WHEN o."transactionId" = $1 THEN 'wallet reference'
                   ELSE 'provider reference' END AS matched
         FROM service_orders o LEFT JOIN users u ON u.id = o."userId"
        WHERE o.id = $1 OR o."transactionId" = $1 OR o."providerReferenceId" = $1
        LIMIT 20`,
      [q],
    );
    for (const o of orders)
      hits.push({ kind: 'recharge', id: o.id, userId: o.user_id, phone: o.phone, matched: o.matched });

    // Wallet references not already covered by a top-up or recharge hit (manual credits, future adjustments).
    if (hits.length === 0) {
      const entries = await this.dataSource.query(
        `SELECT l.id::text AS id, w."userId"::text AS user_id, u.phone
           FROM wallet_ledger l JOIN wallets w ON w.id = l."walletId" LEFT JOIN users u ON u.id = w."userId"
          WHERE l."referenceId" = $1 LIMIT 20`,
        [q],
      );
      for (const e of entries)
        hits.push({ kind: 'ledger', id: e.id, userId: e.user_id, phone: e.phone, matched: 'wallet reference' });
    }
    return hits;
  }

  async list(filters: CustomerFilters, limit: number, rawCursor?: string) {
    const query = this.listQuery(filters, { cursor: decodeCursor(rawCursor) });
    if (!query) return { items: [], nextCursor: null };
    const rows: Record<string, unknown>[] = await this.dataSource.query(query.rows(limit + 1), query.values);
    const more = rows.length > limit;
    const slice = more ? rows.slice(0, limit) : rows;
    const last = slice[slice.length - 1];
    return {
      items: slice.map(toListItem),
      nextCursor: more && last ? encodeCursor({ t: String(last.created_at), id: String(last.id) }) : null,
    };
  }

  listPage(filters: CustomerFilters, request: PageRequest): Promise<NumberedPage<CustomerListItem>> {
    return numberedPage(this.dataSource, request, (asOfUtc) => this.listQuery(filters, { asOfUtc }), toListItem);
  }

  private listQuery(filters: CustomerFilters, start: { cursor?: Cursor; asOfUtc?: string }): ListQuery | null {
    const { cursor, asOfUtc } = start;
    const params = new Params();
    const where: string[] = [];
    if (filters.status) where.push(`u.status = ${params.add(filters.status)}`);
    if (filters.phone) {
      const phone = normalisePhone(filters.phone);
      if (!phone) return null;
      where.push(`u.phone = ${params.add(phone)}`);
    }
    if (asOfUtc) where.push(`u."createdAt" <= ${utcParam(params.add(asOfUtc), true)}`);
    if (cursor) {
      const t = utcParam(params.add(cursorUtc(cursor)), true);
      const id = params.add(cursor.id);
      where.push(`(u."createdAt" < ${t} OR (u."createdAt" = ${t} AND u.id::text < ${id}))`);
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return {
      values: params.values,
      rows: (take, offset = 0) => `
       SELECT u.id::text AS id, u.phone, u."firstName" AS first_name, u."lastName" AS last_name, u.status,
              w.balance, w."heldBalance" AS held, ${isoText('u."createdAt"', true)} AS created_at
         FROM users u LEFT JOIN wallets w ON w."userId" = u.id
        ${filter}
        ORDER BY u."createdAt" DESC, u.id DESC
        LIMIT ${take} OFFSET ${offset}`,
      count: (cap) => `SELECT count(*) FROM (SELECT 1 FROM users u ${filter} LIMIT ${cap}) counted`,
    };
  }

  /** Everything support needs on one page. Each list is capped; the Transactions and Ledger pages go further. */
  async detail(userId: string) {
    if (!UUID_RE.test(userId)) throw notFound();
    const [user] = await this.dataSource.query(
      `SELECT u.id::text AS id, u.phone, u.email, u."firstName" AS first_name, u."lastName" AS last_name, u.status,
              u."authMethod" AS auth_method, ${isoText('u."createdAt"', true)} AS created_at,
              ${isoText('u."lastLogin"', true)} AS last_login,
              w.id::text AS wallet_id, w.balance, w."heldBalance" AS held, w.status AS wallet_status
         FROM users u LEFT JOIN wallets w ON w."userId" = u.id
        WHERE u.id = $1`,
      [userId],
    );
    if (!user) throw notFound();

    const [ledger, transactions, sessions, cmsActions] = await Promise.all([
      this.records.ledger({ userId }, 20),
      this.records.transactions({ userId }, 20),
      this.dataSource.query(
        `SELECT id::text AS id, platform, "deviceName" AS device_name, "appVersion" AS app_version,
                ${isoText('"createdAt"', false)} AS created_at, ${isoText('"lastUsedAt"', false)} AS last_used_at,
                ${isoText('"expiresAt"', false)} AS expires_at
           FROM user_sessions
          WHERE "userId" = $1 AND "revokedAt" IS NULL AND "expiresAt" > now()
          ORDER BY "lastUsedAt" DESC LIMIT 20`,
        [userId],
      ),
      this.dataSource.query(
        `SELECT id::text AS id, action, "cmsUserEmail" AS by_email, after, ${isoText('"createdAt"', false)} AS created_at
           FROM cms_audit_log WHERE "entityType" = 'customer' AND "entityId" = $1
          ORDER BY "createdAt" DESC LIMIT 50`,
        [userId],
      ),
    ]);

    return {
      id: user.id,
      phone: user.phone ?? null,
      email: user.email ?? null,
      name: fullName(user.first_name, user.last_name),
      status: user.status as UserStatus,
      authMethod: user.auth_method,
      createdAt: user.created_at,
      lastLogin: user.last_login,
      wallet: user.wallet_id
        ? {
            id: user.wallet_id,
            balancePaise: toNumber(user.balance),
            heldPaise: toNumber(user.held),
            availablePaise: toNumber(user.balance) - toNumber(user.held),
            status: user.wallet_status,
          }
        : null,
      ledger: ledger.items,
      transactions: transactions.items,
      sessions: sessions.map((s: Record<string, unknown>) => ({
        id: s.id,
        platform: s.platform,
        deviceName: s.device_name,
        appVersion: s.app_version,
        createdAt: s.created_at,
        lastUsedAt: s.last_used_at,
        expiresAt: s.expires_at,
      })),
      cmsActions: cmsActions.map((a: Record<string, unknown>) => ({
        id: a.id,
        action: a.action,
        byEmail: a.by_email,
        reason: (a.after as { reason?: string } | null)?.reason ?? null,
        createdAt: a.created_at,
      })),
    };
  }

  /**
   * Suspend, unsuspend or sign a customer out everywhere, inside the caller's audited transaction. Sessions are
   * revoked in the same transaction: the auth guard trusts any live session, so a suspension must end them at once.
   */
  async act(userId: string, action: CustomerAction, reason: string, actor: CmsActor, m: EntityManager) {
    if (!UUID_RE.test(userId)) throw notFound();
    const user = await m.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });
    if (!user) throw notFound();
    const before = { status: user.status };

    if (action === 'suspend') {
      if (user.status === UserStatus.SUSPENDED) throw rule('This customer is already suspended.');
      await m.update(User, { id: userId }, { status: UserStatus.SUSPENDED });
    } else if (action === 'unsuspend') {
      if (user.status !== UserStatus.SUSPENDED) throw rule('Only a suspended customer can be unsuspended.');
      await m.update(User, { id: userId }, { status: UserStatus.ACTIVE });
    }

    let sessionsEnded = 0;
    if (action !== 'unsuspend') {
      const reasonCode = action === 'suspend' ? SessionRevokeReason.USER_BLOCKED : SessionRevokeReason.CMS_ADMIN;
      const result = await m.update(
        UserSession,
        { userId, revokedAt: IsNull() },
        { revokedAt: () => 'now()', revokedReason: reasonCode },
      );
      sessionsEnded = result.affected ?? 0;
    }

    const status =
      action === 'suspend' ? UserStatus.SUSPENDED : action === 'unsuspend' ? UserStatus.ACTIVE : user.status;
    // BO3.7: the owner hears about every account action, in the same transaction.
    const what = { suspend: 'suspended', unsuspend: 'unsuspended', revoke_sessions: 'signed out everywhere' }[action];
    await this.alerts.add(m, actor, {
      kind: `customer.${action}`,
      severity: action === 'suspend' ? 'warning' : 'info',
      entityType: 'customer',
      entityId: userId,
      summary: `${actor.email} ${what} customer ${user.phone}. Reason: ${reason}`,
    });
    return {
      result: { id: userId, status, sessionsEnded },
      entityId: userId,
      before,
      after: { status, sessionsEnded, reason },
    };
  }
}

/** Accepts 9876543210, 919876543210, +919876543210 (spaces and dashes ignored) → +919876543210. */
export function normalisePhone(raw: string): string | null {
  const compact = raw.replace(/[\s-]/g, '');
  if (/^\+\d{10,15}$/.test(compact)) return compact;
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  if (/^91[6-9]\d{9}$/.test(compact)) return `+${compact}`;
  return null;
}

function fullName(first: unknown, last: unknown): string | null {
  const name = [first, last].filter((part) => typeof part === 'string' && part.trim()).join(' ');
  return name || null;
}

const notFound = () => cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Customer not found');
const rule = (message: string) => cmsError(ErrorCodes.CMS_CUSTOMER_ACTION_RULE, HttpStatus.CONFLICT, message);
