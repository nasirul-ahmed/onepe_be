import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One gateway's or operator's share of a day, stored in the snapshot's `byGateway` / `byOperator` arrays. */
export interface SnapshotSplit {
  key: string;
  count: number;
  successCount: number;
  successPaise: number;
}

/**
 * Back office BO2 (docs/plan-cms-back-office-lean.md, D6): the frozen figures for one IST calendar day, written by
 * DailySnapshotScheduler once the day is over. Read with raw SQL (`date::text`), never as a JS Date: node-postgres
 * would shift a `date` into the Node time zone (docs/important-issues.md I3).
 *
 * Flow figures (top-ups, recharges, users) can be recomputed from the source tables at any time. "Owed to users" can't:
 * it is the sum of wallet balances when the snapshot was taken, so it is null for a day captured late (see
 * `owedCapturedAt`), and a rebuild keeps the original value.
 */
@Entity('daily_money_snapshots')
export class DailyMoneySnapshot {
  /** IST calendar day. */
  @PrimaryColumn({ type: 'date' })
  date: string;

  /** Σ wallet balance (paise) at `owedCapturedAt`; null when the day wasn't captured on the following day. */
  @Column({ type: 'bigint', nullable: true })
  owedToUsersPaise: string | null;

  /** Σ held balance (paise) at `owedCapturedAt`: money reserved for recharges still in flight. */
  @Column({ type: 'bigint', nullable: true })
  heldPaise: string | null;

  /** The rewards account's balance (paise) at `owedCapturedAt`; null before the account existed. */
  @Column({ type: 'bigint', nullable: true })
  rewardAccountPaise: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  owedCapturedAt: Date | null;

  @Column({ type: 'int' })
  topupCount: number;

  @Column({ type: 'int' })
  topupSuccessCount: number;

  /** Failed or expired. */
  @Column({ type: 'int' })
  topupFailedCount: number;

  @Column({ type: 'int' })
  topupRefundedCount: number;

  /** Still pending when the snapshot was taken. */
  @Column({ type: 'int' })
  topupPendingCount: number;

  @Column({ type: 'bigint' })
  topupSuccessPaise: string;

  @Column({ type: 'int' })
  rechargeCount: number;

  @Column({ type: 'int' })
  rechargeSuccessCount: number;

  @Column({ type: 'int' })
  rechargeFailedCount: number;

  /** Initiated, processing or pending when the snapshot was taken. */
  @Column({ type: 'int' })
  rechargePendingCount: number;

  /** Converted from the orders' rupees. */
  @Column({ type: 'bigint' })
  rechargeSuccessPaise: string;

  /** Top-ups created that day that carry a review flag. */
  @Column({ type: 'int' })
  flaggedTopupCount: number;

  @Column({ type: 'int' })
  newUsers: number;

  /** Distinct customers with at least one ledger entry that day. */
  @Column({ type: 'int' })
  activeUsers: number;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  byGateway: SnapshotSplit[];

  @Column({ type: 'jsonb', default: () => `'[]'` })
  byOperator: SnapshotSplit[];

  @Column({ type: 'timestamptz', default: () => 'now()' })
  capturedAt: Date;

  /** `scheduler`, or the CMS user id that rebuilt it. */
  @Column({ type: 'varchar', length: 64 })
  capturedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  rebuiltAt: Date | null;
}
