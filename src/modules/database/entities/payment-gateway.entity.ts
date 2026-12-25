import { PaymentGateway } from '@shared/enums/payment.enum';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Per-gateway settings the CMS edits (Phase C). Credentials never live here: they stay in env, and a gateway only
 * takes payments when it is switched on here AND its credentials are configured (PaymentProviderFactory).
 * `config` holds the non-secret PaymentGatewayConfig (modules/payments/gateway-config.ts), validated on every save.
 */
@Entity('payment_gateways')
@Index('UQ_payment_gateways_single_default', ['isDefault'], { unique: true, where: '"isDefault"' })
export class PaymentGatewayEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'enum', enum: PaymentGateway, unique: true })
  name: PaymentGateway;

  /** Switched on for NEW top-ups. Open top-ups are always settled, whatever this says. */
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** The gateway new top-ups use. At most one row (partial unique index). */
  @Column({ type: 'boolean', default: false })
  isDefault: boolean;

  @Column({ type: 'varchar', length: 64, default: '' })
  displayName: string;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  config: Record<string, unknown>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
