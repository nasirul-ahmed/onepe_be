import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

/** One box the app shows on the "your details" step, for example "Consumer number". */
export interface BillerField {
  name: string;
  label: string;
  /** Whole-value regular expression, checked in the app for the user and on the server for safety. */
  pattern: string;
  /** Shown under the box and as the error, for example "10 digits, printed on your bill". */
  hint: string;
  keyboard: 'numeric' | 'text';
  maxLength: number;
}

/**
 * exact: the full bill must be paid (electricity). range: the user picks an amount between two limits (DTH, FASTag,
 * credit card).
 */
export type BillerAmountMode = 'exact' | 'range';

/**
 * A company that bills can be paid to. Rows come from the provider (BillersSyncService); staff only switch them on or
 * off, and a sync never changes that switch.
 */
@Entity('billers')
@Unique('UQ_billers_provider_code', ['providerCode', 'code'])
@Index('IDX_billers_category', ['category'])
export class Biller {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_billers' })
  id: string;

  /** The adapter that takes payments for this biller, IServiceProvider.getId(). */
  @Column({ type: 'varchar', length: 32 })
  providerCode: string;

  /** The provider's own id for the biller. */
  @Column({ type: 'varchar', length: 64 })
  code: string;

  @Column({ type: 'varchar', length: 128 })
  name: string;

  /** Matches `app_services.billerCategory`. */
  @Column({ type: 'varchar', length: 32 })
  category: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  region: string | null;

  /** The first field is the customer's number: it becomes the order's targetIdentifier. */
  @Column({ type: 'jsonb' })
  fields: BillerField[];

  @Column({ type: 'varchar', length: 8 })
  amountMode: BillerAmountMode;

  /** Staff switch. */
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** False once the provider stops listing it. */
  @Column({ type: 'boolean', default: true })
  isOffered: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
