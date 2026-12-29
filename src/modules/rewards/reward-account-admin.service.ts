import {
  isoText,
  istToday,
  numberedPage,
  NumberedPage,
  PageRequest,
  toNumber,
} from '@modules/back-office/back-office-sql';
import { OwnerAlertsService } from '@modules/back-office/owner-alerts.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { RewardEntryKind } from '@modules/database/entities/reward-account-entry.entity';
import { Injectable } from '@nestjs/common';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager } from 'typeorm';

export interface RewardAccountView {
  balancePaise: number;
  /** Cash on scratch cards that aren't opened yet. */
  reservedPaise: number;
  /** What new rewards can use. */
  freePaise: number;
  lowBalancePaise: number;
  /** The most one user can get per financial year. */
  yearlyLimitPaise: number;
  isLow: boolean;
  /** Since the account began. */
  addedPaise: number;
  paidPaise: number;
  takenOutPaise: number;
}

export interface RewardAccountSettings {
  lowBalancePaise?: number;
  yearlyLimitPaise?: number;
}

export interface RewardAccountEntryView {
  id: string;
  kind: RewardEntryKind;
  amountPaise: number;
  balanceAfterPaise: number;
  sourceId: string;
  userId: string | null;
  phone: string | null;
  bankReference: string | null;
  note: string | null;
  createdAt: string;
}

/** What the CMS shows of the rewards account, and the owner's warning when it runs low. Moves no money. */
@Injectable()
export class RewardAccountAdminService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: CmsAuditService,
    private readonly alerts: OwnerAlertsService,
  ) {}

  async overview(m: EntityManager = this.dataSource.manager): Promise<RewardAccountView> {
    // One statement, so the totals always add up to the balance.
    const [row] = await m.query(
      `SELECT a."balancePaise", a."reservedPaise", a."lowBalancePaise", a."yearlyLimitPaise", t.*
         FROM reward_account a,
              (SELECT COALESCE(sum("amountPaise") FILTER (WHERE kind IN ('opening', 'funding')), 0) AS added,
                      COALESCE(-sum("amountPaise") FILTER (WHERE kind IN ('scratch_card', 'invite')), 0) AS paid,
                      COALESCE(-sum("amountPaise") FILTER (WHERE kind = 'withdrawal'), 0) AS taken_out
                 FROM reward_account_entries) t`,
    );
    const balancePaise = toNumber(row.balancePaise);
    const reservedPaise = toNumber(row.reservedPaise);
    const lowBalancePaise = toNumber(row.lowBalancePaise);
    const freePaise = balancePaise - reservedPaise;
    return {
      balancePaise,
      reservedPaise,
      freePaise,
      lowBalancePaise,
      yearlyLimitPaise: toNumber(row.yearlyLimitPaise),
      isLow: freePaise < lowBalancePaise,
      addedPaise: toNumber(row.added),
      paidPaise: toNumber(row.paid),
      takenOutPaise: toNumber(row.taken_out),
    };
  }

  entries(request: PageRequest): Promise<NumberedPage<RewardAccountEntryView>> {
    return numberedPage(
      this.dataSource,
      request,
      (asOfUtc) => {
        const from = `FROM reward_account_entries e`;
        const filter = `WHERE e."createdAt" <= ($1::timestamp AT TIME ZONE 'UTC')`;
        return {
          values: [asOfUtc],
          // By id: entries of one moment stay in the order the balance changed.
          rows: (take, offset = 0) => `
            SELECT e.id, e.kind, e."amountPaise", e."balanceAfterPaise", e."sourceId", e."userId", u.phone,
                   e."bankReference", e.note, ${isoText('e."createdAt"', false)} AS "createdAt"
              ${from} LEFT JOIN users u ON u.id = e."userId"
             ${filter} ORDER BY e.id DESC LIMIT ${take} OFFSET ${offset}`,
          count: (cap) => `SELECT count(*) FROM (SELECT 1 ${from} ${filter} LIMIT ${cap}) counted`,
        };
      },
      (row) =>
        ({
          ...row,
          amountPaise: toNumber(row.amountPaise),
          balanceAfterPaise: toNumber(row.balanceAfterPaise),
        }) as RewardAccountEntryView,
    );
  }

  updateSettings(actor: CmsActor, patch: RewardAccountSettings): Promise<RewardAccountView> {
    return this.audit.audited(actor, 'reward_account.update', 'reward_account', async (m) => {
      const [row] = await m.query(`SELECT "lowBalancePaise", "yearlyLimitPaise" FROM reward_account FOR UPDATE`);
      const before: Required<RewardAccountSettings> = {
        lowBalancePaise: toNumber(row.lowBalancePaise),
        yearlyLimitPaise: toNumber(row.yearlyLimitPaise),
      };
      const after = {
        lowBalancePaise: patch.lowBalancePaise ?? before.lowBalancePaise,
        yearlyLimitPaise: patch.yearlyLimitPaise ?? before.yearlyLimitPaise,
      };
      await m.query(`UPDATE reward_account SET "lowBalancePaise" = $1, "yearlyLimitPaise" = $2, "updatedAt" = now()`, [
        after.lowBalancePaise,
        after.yearlyLimitPaise,
      ]);
      if (after.yearlyLimitPaise !== before.yearlyLimitPaise) {
        await this.alerts.add(m, actor, {
          kind: 'rewards.changed',
          severity: 'warning',
          entityType: 'reward_account',
          entityId: 'main',
          summary: `${actor.email} changed the yearly reward limit per user from ${formatPaise(before.yearlyLimitPaise)} to ${formatPaise(after.yearlyLimitPaise)}.`,
        });
      }
      return { result: await this.overview(m), entityId: 'main', before, after };
    });
  }

  /** Tells the owner at most once a day, and only while some reward is switched on. */
  async warnIfLow(): Promise<boolean> {
    const { isLow, freePaise } = await this.overview();
    if (!isLow) return false;
    const active = await this.dataSource.query(`SELECT 1 FROM reward_campaigns WHERE "isActive" LIMIT 1`);
    if (!active.length) return false;
    return this.alerts.addOnce({
      kind: 'reward_account.low',
      severity: 'warning',
      entityType: 'reward_account',
      entityId: istToday(),
      summary: `The rewards account has ${formatPaise(freePaise)} left. When it is empty, customers get no new rewards.`,
    });
  }
}
