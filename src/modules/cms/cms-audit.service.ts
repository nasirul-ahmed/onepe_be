import { CmsAuditLog } from '@modules/database/entities/cms-audit-log.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CMSRole } from '@shared/enums/cms-enums';
import { DataSource, EntityManager, Repository } from 'typeorm';

/** Who is acting, as the CMS guard resolved it. `null` id for unauthenticated events (a failed login). */
export interface CmsActor {
  id: string | null;
  email: string | null;
  role?: CMSRole;
  ip: string | null;
  userAgent: string | null;
}

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

/**
 * Field names never written to the audit log, at any depth: anything ending in password, secret, token, key or
 * signature (password, totpSecretEnc, refreshToken, apiKey...). Flags such as `passwordChanged` or `totpEnabled` stay.
 */
const SECRET_KEY = /(password|secret|secretenc|token|apikey|api_key|signature)$/i;

/** Deep copy without secret fields; dates become ISO strings, so the result is plain JSON. */
export function redactForAudit(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  const walk = (v: unknown): unknown => {
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, inner] of Object.entries(v)) {
        if (!SECRET_KEY.test(k)) out[k] = walk(inner);
      }
      return out;
    }
    return v;
  };
  const result = walk(value);
  return result && typeof result === 'object' && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : { value: result };
}

export interface AuditListQuery {
  page: number;
  limit: number;
  entityType?: string;
  action?: string;
  cmsUserId?: string;
}

@Injectable()
export class CmsAuditService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(CmsAuditLog) private readonly logs: Repository<CmsAuditLog>,
  ) {}

  /** Inserts one row. Pass the write's transaction manager so the change and its record commit together. */
  async record(actor: CmsActor, entry: AuditEntry, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(CmsAuditLog) : this.logs;
    await repo.insert({
      cmsUserId: actor.id,
      cmsUserEmail: actor.email,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: redactForAudit(entry.before),
      after: redactForAudit(entry.after),
      ip: actor.ip?.slice(0, 64) ?? null,
      userAgent: actor.userAgent?.slice(0, 256) ?? null,
    });
  }

  /**
   * Runs a CMS write and its audit row in one transaction: either both commit or neither does. `afterCommit` runs
   * only once the data is committed (cache invalidation), so no reader can re-cache the old value in between.
   */
  async audited<T>(
    actor: CmsActor,
    action: string,
    entityType: string,
    work: (
      manager: EntityManager,
    ) => Promise<{ result: T; entityId?: string | null; before?: unknown; after?: unknown }>,
    afterCommit?: () => Promise<unknown>,
  ): Promise<T> {
    const result = await this.dataSource.transaction(async (manager) => {
      const outcome = await work(manager);
      await this.record(
        actor,
        { action, entityType, entityId: outcome.entityId, before: outcome.before, after: outcome.after },
        manager,
      );
      return outcome.result;
    });
    if (afterCommit) await afterCommit();
    return result;
  }

  async list(query: AuditListQuery) {
    const qb = this.logs.createQueryBuilder('a').orderBy('a.createdAt', 'DESC').addOrderBy('a.id', 'DESC');
    if (query.entityType) qb.andWhere('a.entityType = :entityType', { entityType: query.entityType });
    if (query.action) qb.andWhere('a.action = :action', { action: query.action });
    if (query.cmsUserId) qb.andWhere('a.cmsUserId = :cmsUserId', { cmsUserId: query.cmsUserId });
    const [items, total] = await qb
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();
    return { items, total, page: query.page, limit: query.limit };
  }
}
