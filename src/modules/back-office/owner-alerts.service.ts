import type { CmsActor } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { DataSource, EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor, Params } from './back-office-sql';
import type { Page } from './money-records.service';

export interface OwnerAlertInput {
  kind: string;
  severity?: 'info' | 'warning' | 'error';
  entityType: string;
  entityId: string;
  summary: string;
}

export interface OwnerAlertView {
  id: string;
  kind: string;
  severity: 'info' | 'warning' | 'error';
  entityType: string;
  entityId: string;
  summary: string;
  actorEmail: string | null;
  createdAt: string;
  seenAt: string | null;
}

const ISO = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * Back office BO3.1 (D4): the owner's "needs your attention" list. `add` takes the caller's transaction manager, so an
 * alert is written exactly when the action it reports commits.
 */
@Injectable()
export class OwnerAlertsService {
  constructor(private readonly dataSource: DataSource) {}

  async add(m: EntityManager, actor: CmsActor, alert: OwnerAlertInput): Promise<void> {
    await m.query(
      `INSERT INTO cms_owner_alerts (kind, severity, "entityType", "entityId", summary, "actorId", "actorEmail")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        alert.kind,
        alert.severity ?? 'info',
        alert.entityType,
        alert.entityId,
        alert.summary.slice(0, 500),
        actor.id,
        actor.email,
      ],
    );
  }

  /**
   * A system reminder raised at most once per (kind, day): kinds covered by the partial unique index
   * `UQ_cms_owner_alerts_once` (today: `bank_check.overdue`). Safe for every instance's scheduler to call at once.
   * Returns true when this call wrote it.
   */
  async addOnce(alert: OwnerAlertInput): Promise<boolean> {
    if (alert.kind !== 'bank_check.overdue') {
      throw new Error(`addOnce has no unique index for "${alert.kind}"; extend UQ_cms_owner_alerts_once first`);
    }
    const rows = await this.dataSource.query(
      `INSERT INTO cms_owner_alerts (kind, severity, "entityType", "entityId", summary, "actorEmail")
       VALUES ($1, $2, $3, $4, $5, 'system')
       ON CONFLICT (kind, "entityId") WHERE kind = 'bank_check.overdue' DO NOTHING
       RETURNING id`,
      [alert.kind, alert.severity ?? 'info', alert.entityType, alert.entityId, alert.summary.slice(0, 500)],
    );
    return rows.length > 0;
  }

  async list(unseenOnly: boolean, limit: number, rawCursor?: string): Promise<Page<OwnerAlertView>> {
    const cursor = decodeCursor(rawCursor);
    const p = new Params();
    const where: string[] = [];
    if (unseenOnly) where.push(`a."seenAt" IS NULL`);
    if (cursor) {
      where.push(`(a."createdAt", a.id) < (${p.add(cursor.t)}::timestamptz, ${p.add(cursor.id)}::uuid)`);
    }
    const rows: Record<string, unknown>[] = await this.dataSource.query(
      `SELECT a.id, a.kind, a.severity, a."entityType", a."entityId", a.summary, a."actorEmail",
              ${ISO('a."createdAt"')} AS "createdAt", ${ISO('a."seenAt"')} AS "seenAt"
         FROM cms_owner_alerts a
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY a."createdAt" DESC, a.id DESC
        LIMIT ${p.add(limit + 1)}`,
      p.values,
    );
    const items = rows.slice(0, limit) as unknown as OwnerAlertView[];
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: rows.length > limit && last ? encodeCursor({ t: last.createdAt, id: last.id }) : null,
    };
  }

  async unseenCount(): Promise<number> {
    const [row] = await this.dataSource.query(`SELECT count(*)::int AS n FROM cms_owner_alerts WHERE "seenAt" IS NULL`);
    return row.n;
  }

  /** Marks one alert, or every unseen one, as seen. Returns how many changed (already-seen ones are left alone). */
  async markSeen(m: EntityManager, actor: CmsActor, id: string | 'all'): Promise<number> {
    const result: [unknown[], number] = await m.query(
      `UPDATE cms_owner_alerts SET "seenAt" = now(), "seenBy" = $1
        WHERE "seenAt" IS NULL ${id === 'all' ? '' : 'AND id = $2'}`,
      id === 'all' ? [actor.id] : [actor.id, id],
    );
    const changed = result[1];
    if (id !== 'all' && changed === 0) {
      const exists = await m.query(`SELECT 1 FROM cms_owner_alerts WHERE id = $1`, [id]);
      if (!exists.length) throw cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND, 'Alert not found');
    }
    return changed;
  }
}
