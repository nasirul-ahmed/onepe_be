import { PaymentGatewayEntity } from '@modules/database/entities/payment-gateway.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { EntityManager } from 'typeorm';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import {
  CASHFREE_PAYMENT_METHODS,
  ConfigIssue,
  defaultGatewayConfig,
  GATEWAYS_WITH_METHOD_FILTER,
  SETTLEMENT_DELAY_MAX_DAYS,
  TOPUP_MAX_PAISE,
  TOPUP_MIN_PAISE,
  validateGatewayConfig,
} from './gateway-config';
import { PaymentGatewaySettingsService } from './payment-gateway-settings.service';

export interface GatewayView {
  name: PaymentGateway;
  displayName: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  /** Switched on AND able to run: new top-ups can use it. */
  running: boolean;
  /** Why it can't run whatever the switch says (credentials, demo rules). */
  unavailableReason: string | null;
  config: Record<string, unknown>;
  /** The stored config is invalid, so the defaults are in force. */
  configInvalid: boolean;
  supportsPaymentMethods: boolean;
  updatedAt: Date;
}

export interface GatewayPatch {
  isActive?: boolean;
  displayName?: string;
  sortOrder?: number;
  /** Required when switching off the default while another gateway can take over. */
  newDefault?: PaymentGateway;
}

/** Everything the CMS editor needs to build and check a config document. */
export const GATEWAY_CONFIG_SCHEMA_INFO = {
  defaultConfig: defaultGatewayConfig(),
  limits: { minAmountPaise: TOPUP_MIN_PAISE, maxAmountPaise: TOPUP_MAX_PAISE },
  paymentMethods: CASHFREE_PAYMENT_METHODS,
  gatewaysWithPaymentMethods: GATEWAYS_WITH_METHOD_FILTER,
  settlementDelayMaxDays: SETTLEMENT_DELAY_MAX_DAYS,
};

const rule = (message: string) =>
  new ClientError({
    context: 'PaymentGatewayAdminService',
    code: ErrorCodes.CMS_PAYMENT_CONFIG_RULE,
    httpCode: HttpStatus.CONFLICT,
    message,
  });

/**
 * The rules for changing gateways from the CMS. Every write locks all gateway rows (a handful) in name order, so two
 * admins can't, for example, both switch off a different gateway and leave the default unable to run. Callers run
 * these inside CmsAuditService.audited() and reload the settings after the commit.
 */
@Injectable()
export class PaymentGatewayAdminService {
  constructor(
    private readonly settings: PaymentGatewaySettingsService,
    private readonly factory: PaymentProviderFactory,
  ) {}

  list(): GatewayView[] {
    return this.settings.all().map((s) => {
      const unavailableReason = this.factory.unavailableReason(s.name) ?? null;
      return {
        name: s.name,
        displayName: s.displayName,
        isActive: s.isActive,
        isDefault: s.isDefault,
        sortOrder: s.sortOrder,
        running: s.isActive && !unavailableReason,
        unavailableReason,
        config: s.storedConfig,
        configInvalid: s.storedConfigInvalid,
        supportsPaymentMethods: GATEWAYS_WITH_METHOD_FILTER.includes(s.name),
        updatedAt: s.updatedAt,
      };
    });
  }

  async update(name: PaymentGateway, patch: GatewayPatch, m: EntityManager) {
    const rows = await this.settings.lockAll(m);
    const target = this.find(rows, name);
    const before = structuredClone(rows);

    if (patch.newDefault !== undefined && !(patch.isActive === false && target.isDefault)) {
      throw rule('newDefault is only used when switching off the default gateway');
    }

    if (patch.isActive === true && !target.isActive) this.assertCanRun(name);

    if (patch.isActive === false && target.isDefault) {
      const others = rows.filter((r) => r.name !== name && r.isActive && !this.factory.unavailableReason(r.name));
      if (others.length && !patch.newDefault) {
        throw rule(
          `Choose which gateway takes over as default (${others.map((r) => r.name).join(', ')}) when switching off the default`,
        );
      }
      if (patch.newDefault) {
        const next = this.find(rows, patch.newDefault);
        if (!others.includes(next))
          throw rule(`${patch.newDefault} must be switched on and able to run to become default`);
        await this.moveDefault(m, target, next);
      }
      // No other gateway can run: switching off the default pauses new top-ups, which is allowed on purpose.
    }

    const changes: Partial<PaymentGatewayEntity> = {};
    if (patch.isActive !== undefined) changes.isActive = patch.isActive;
    if (patch.displayName !== undefined) changes.displayName = patch.displayName;
    if (patch.sortOrder !== undefined) changes.sortOrder = patch.sortOrder;
    if (Object.keys(changes).length) await m.getRepository(PaymentGatewayEntity).update({ id: target.id }, changes);

    return { before, after: await this.lockAll(m) };
  }

  async setDefault(name: PaymentGateway, m: EntityManager) {
    const rows = await this.settings.lockAll(m);
    const target = this.find(rows, name);
    const before = structuredClone(rows);
    if (target.isDefault) return { before, after: rows };

    this.assertCanRun(name);
    if (!target.isActive) throw rule(`Switch ${name} on before making it the default`);

    const current = rows.find((r) => r.isDefault);
    await this.moveDefault(m, current, target);
    return { before, after: await this.lockAll(m) };
  }

  /** Dry run for the CMS editor: the same validation a save does, nothing written. */
  validateConfig(name: PaymentGateway, config: unknown) {
    const result = validateGatewayConfig(name, config);
    return result.valid ? { valid: true, issues: [], config: result.config } : { valid: false, issues: result.issues };
  }

  async saveConfig(name: PaymentGateway, config: unknown, m: EntityManager) {
    const result = validateGatewayConfig(name, config);
    if (!result.valid) throw invalidConfig(result.issues);

    const rows = await this.settings.lockAll(m);
    const target = this.find(rows, name);
    const before = structuredClone(target.config);
    await m
      .getRepository(PaymentGatewayEntity)
      .update({ id: target.id }, { config: result.config as unknown as Record<string, unknown> });
    return { before, after: result.config };
  }

  private lockAll(m: EntityManager) {
    return this.settings.lockAll(m);
  }

  private find(rows: PaymentGatewayEntity[], name: PaymentGateway): PaymentGatewayEntity {
    const row = rows.find((r) => r.name === name);
    if (!row) {
      throw new ClientError({
        context: 'PaymentGatewayAdminService',
        code: ErrorCodes.CMS_ENTITY_NOT_FOUND,
        httpCode: HttpStatus.NOT_FOUND,
        message: 'Not found',
      });
    }
    return row;
  }

  private assertCanRun(name: PaymentGateway): void {
    const reason = this.factory.unavailableReason(name);
    if (reason) throw rule(`${name} can't be switched on here: ${reason}`);
  }

  /** Old default off first, then the new one on: the partial unique index never sees two defaults. */
  private async moveDefault(m: EntityManager, from: PaymentGatewayEntity | undefined, to: PaymentGatewayEntity) {
    const repo = m.getRepository(PaymentGatewayEntity);
    if (from) await repo.update({ id: from.id }, { isDefault: false });
    await repo.update({ id: to.id }, { isDefault: true });
  }
}

/** 422 with the issues in the same field-error shape as DTO validation, which the admin app already displays. */
function invalidConfig(issues: ConfigIssue[]): ClientError {
  return new ClientError({
    context: 'PaymentGatewayAdminService',
    code: ErrorCodes.CMS_PAYMENT_CONFIG_INVALID,
    httpCode: HttpStatus.UNPROCESSABLE_ENTITY,
    message: 'The configuration is not valid',
    public: {
      issues,
      errors: issues.map((i) => ({ property: i.path || 'config', constraints: { config: i.message } })),
    },
  });
}
