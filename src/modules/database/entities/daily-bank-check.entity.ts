import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

export type BankCheckStatus = 'ok' | 'mismatch';

/**
 * Back office BO4 (docs/plan-cms-back-office-lean.md, D7): once a day, staff type the company bank account's closing
 * balance; the CMS compares it with what OnePe owes users on that day. One row per IST day: the primary key refuses a
 * second entry, and a super admin corrects an entry as an audited edit.
 *
 * The figures it was compared with are copied onto the row, so the record still reads the same if the snapshot or a
 * gateway's settlement setting changes later. A checked day's snapshot can no longer be rebuilt. Read with raw SQL
 * (`date::text`), never as a JS Date (docs/important-issues.md I3). Nothing here moves money.
 */
@Entity('daily_bank_checks')
export class DailyBankCheck {
  /** IST calendar day the balance is for (its closing balance). */
  @PrimaryColumn({ type: 'date' })
  date: string;

  /** What staff typed: the bank account's closing balance that day, in paise. */
  @Column({ type: 'bigint' })
  bankClosingPaise: string;

  /** The day's snapshot "owed to users" (Σ wallet balances, captured just after the day ended). */
  @Column({ type: 'bigint' })
  owedToUsersPaise: string;

  /** The rewards account's balance then: company money that must be in the bank too. 0 before the account existed. */
  @Column({ type: 'bigint', default: 0 })
  rewardAccountPaise: string;

  /** Successful top-ups the gateways had probably not paid into the bank yet (per-gateway settlement days). */
  @Column({ type: 'bigint' })
  unsettledEstimatePaise: string;

  /** bank + unsettled − owed − rewards account. Negative: the bank doesn't cover them. */
  @Column({ type: 'bigint' })
  gapPaise: string;

  /** How far below zero the gap may go and still count as `ok`. */
  @Column({ type: 'bigint' })
  tolerancePaise: string;

  /** `mismatch` when the gap is below −tolerance; then an explanation is required and the owner is alerted. */
  @Column({ type: 'varchar', length: 16 })
  status: BankCheckStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  explanation: string | null;

  /** The CMS user who entered it; no foreign key, like the audit log. */
  @Column({ type: 'uuid' })
  enteredBy: string;

  @Column({ type: 'varchar', length: 255 })
  enteredByEmail: string;

  @CreateDateColumn({ type: 'timestamptz' })
  checkedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  correctedAt: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  correctedByEmail: string | null;
}
