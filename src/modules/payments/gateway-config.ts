import { PaymentGateway } from '@shared/enums/payment.enum';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  Max,
  Min,
  ValidateNested,
  validateSync,
  ValidationError,
} from 'class-validator';

/**
 * The non-secret settings of one payment gateway, stored in `payment_gateways.config` and edited as JSON in the CMS.
 * Every field here is read by code; a setting nothing reads would only mislead whoever edits it. Credentials never go
 * here: they stay in env (unknown keys are rejected, so a pasted key is refused rather than stored).
 */
export interface PaymentGatewayConfig {
  /** Structure version. Bump it (and migrate stored rows) when the structure changes incompatibly. */
  version: 1;
  /** Per-top-up amount limits in paise, enforced when a top-up starts, inside the app-wide limits below. */
  limits: { minAmountPaise: number; maxAmountPaise: number };
  /**
   * Payment methods shown at checkout. Empty means every method the gateway account has enabled.
   * Only Cashfree can enforce this server-side (`order_meta.payment_methods`), so other gateways must leave it empty.
   */
  checkout: { paymentMethods: CashfreePaymentMethod[] };
  /**
   * Back office BO4: how many days after a successful top-up this gateway pays the money into the company account,
   * per your agreement with it. The daily bank check counts top-ups from the last `delayDays` days as "not in the bank
   * yet" (an estimate). 0: same day. Optional in stored JSON (configs saved before BO4); missing means the default.
   */
  settlement: { delayDays: number };
}

/** App-wide top-up limits (₹1 to ₹50,000). A gateway's own limits must sit inside them. */
export const TOPUP_MIN_PAISE = 100;
export const TOPUP_MAX_PAISE = 5_000_000;

/**
 * Values Cashfree accepts in `order_meta.payment_methods` (cashfree-pg API docs): credit card, debit card,
 * net banking, UPI, wallets ("app"). Corporate and prepaid cards and PayPal are left out on purpose.
 */
export const CASHFREE_PAYMENT_METHODS = ['upi', 'cc', 'dc', 'nb', 'app'] as const;
export type CashfreePaymentMethod = (typeof CASHFREE_PAYMENT_METHODS)[number];

/** Settlement delay bounds and default for the bank check estimate (BO4). */
export const SETTLEMENT_DELAY_MAX_DAYS = 7;
export const SETTLEMENT_DELAY_DEFAULT_DAYS = 1;

export const GATEWAYS_WITH_METHOD_FILTER: readonly PaymentGateway[] = [PaymentGateway.CASHFREE];

/** What a new row gets, and what "Reset to default" in the CMS loads. */
export function defaultGatewayConfig(): PaymentGatewayConfig {
  return {
    version: 1,
    limits: { minAmountPaise: TOPUP_MIN_PAISE, maxAmountPaise: TOPUP_MAX_PAISE },
    checkout: { paymentMethods: [] },
    settlement: { delayDays: SETTLEMENT_DELAY_DEFAULT_DAYS },
  };
}

class LimitsDto {
  @IsInt()
  @Min(TOPUP_MIN_PAISE)
  @Max(TOPUP_MAX_PAISE)
  minAmountPaise: number;

  @IsInt()
  @Min(TOPUP_MIN_PAISE)
  @Max(TOPUP_MAX_PAISE)
  maxAmountPaise: number;
}

class CheckoutDto {
  @IsArray()
  @ArrayUnique()
  @IsIn(CASHFREE_PAYMENT_METHODS as unknown as string[], { each: true })
  paymentMethods: string[];
}

class SettlementDto {
  @IsInt()
  @Min(0)
  @Max(SETTLEMENT_DELAY_MAX_DAYS)
  delayDays: number;
}

class GatewayConfigDto {
  @Equals(1, { message: 'version must be 1' })
  version: number;

  @IsObject()
  @ValidateNested()
  @Type(() => LimitsDto)
  limits: LimitsDto;

  @IsObject()
  @ValidateNested()
  @Type(() => CheckoutDto)
  checkout: CheckoutDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SettlementDto)
  settlement?: SettlementDto;
}

export interface ConfigIssue {
  /** Dotted path into the JSON, e.g. `limits.maxAmountPaise`; empty for the whole document. */
  path: string;
  message: string;
}

export type ConfigValidation =
  { valid: true; config: PaymentGatewayConfig; issues: [] } | { valid: false; issues: ConfigIssue[] };

/**
 * Validates a whole config document for one gateway. The full structure is required (the CMS editor starts from the
 * current or default config), unknown keys are errors, and the cross-field and per-gateway rules run after the
 * shape checks pass.
 */
export function validateGatewayConfig(gateway: PaymentGateway, input: unknown): ConfigValidation {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { valid: false, issues: [{ path: '', message: 'The configuration must be a JSON object' }] };
  }

  const dto = plainToInstance(GatewayConfigDto, input);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: true });
  const issues = flattenErrors(errors);
  if (issues.length) return { valid: false, issues };

  if (dto.limits.minAmountPaise > dto.limits.maxAmountPaise) {
    issues.push({ path: 'limits.minAmountPaise', message: 'minAmountPaise must not be greater than maxAmountPaise' });
  }
  if (dto.checkout.paymentMethods.length && !GATEWAYS_WITH_METHOD_FILTER.includes(gateway)) {
    issues.push({
      path: 'checkout.paymentMethods',
      message: `${gateway} can't restrict payment methods from the server; leave the list empty`,
    });
  }
  if (issues.length) return { valid: false, issues };

  // Rebuilt from the validated values only, so nothing outside the structure can be stored.
  return {
    valid: true,
    issues: [],
    config: {
      version: 1,
      limits: { minAmountPaise: dto.limits.minAmountPaise, maxAmountPaise: dto.limits.maxAmountPaise },
      checkout: { paymentMethods: [...dto.checkout.paymentMethods] as CashfreePaymentMethod[] },
      settlement: { delayDays: dto.settlement?.delayDays ?? SETTLEMENT_DELAY_DEFAULT_DAYS },
    },
  };
}

/**
 * The config code should act on for a stored value. A row saved before Phase C, or edited by hand into something
 * invalid, falls back to the defaults instead of breaking top-ups; the caller reports it.
 */
export function effectiveGatewayConfig(
  gateway: PaymentGateway,
  stored: unknown,
): { config: PaymentGatewayConfig; usedDefault: boolean } {
  const result = validateGatewayConfig(gateway, stored);
  return result.valid
    ? { config: result.config, usedDefault: false }
    : { config: defaultGatewayConfig(), usedDefault: true };
}

function flattenErrors(errors: ValidationError[], parent = ''): ConfigIssue[] {
  return errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => ({
      path,
      // class-validator writes "property x should not exist" for unknown keys; name the full path instead.
      message: message.startsWith(`property ${error.property} should not exist`)
        ? `Unknown setting "${path}" (secrets and keys belong in env, not here)`
        : message,
    }));
    return [...own, ...flattenErrors(error.children ?? [], path)];
  });
}
