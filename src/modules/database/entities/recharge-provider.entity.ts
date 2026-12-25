import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

/**
 * Per-provider settings the CMS edits (Phase C). A row can't add a provider: `code` must match an adapter registered
 * in ProviderFactory (IServiceProvider.getId()), and credentials stay in env.
 * Switching a provider off stops NEW recharges only; orders it already took keep polling it.
 */
@Entity('recharge_providers')
@Unique('UQ_recharge_providers_code', ['code'])
export class RechargeProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32 })
  code: string;

  @Column({ type: 'varchar', length: 64, default: '' })
  displayName: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** Lower runs first. Among equal priorities the provider with the best recent success rate wins. */
  @Column({ type: 'int', default: 100 })
  priority: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
