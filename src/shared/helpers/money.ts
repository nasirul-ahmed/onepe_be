import BigNumber from 'bignumber.js';
import { toBigDecimal } from './arithmetic';

/**
 * Money units (see docs/m4-money-units.md):
 * - PAISE (integer): everything in the wallet domain — wallets, wallet_ledger, transactions, wallet_topups,
 *   payment adapters' CreatePayment / CreateOrderResult / WebhookResult amounts, and API responses that
 *   carry those values.
 * - RUPEES (decimal): user input for top-ups, mobile_plans.amount and service_orders.amount (decimal(10,2)),
 *   and what a gateway's order API is sent when it expects rupees (Cashfree).
 * Convert once, at the edge, with these helpers. Never use float arithmetic: 55.1 * 100 is 5509.999999999999.
 */

/** Rupees → integer paise (rounds half-up to the nearest paisa). Throws on anything that isn't a finite amount. */
export function rupeesToPaise(rupees: number | string): number {
  const paise = toBigDecimal(rupees).times(100).integerValue(BigNumber.ROUND_HALF_UP).toNumber();
  if (!Number.isSafeInteger(paise)) throw new Error(`Invalid rupee amount: ${String(rupees)}`);
  return paise;
}

/** Integer paise → rupees as a number with at most 2 decimals. Throws unless given a safe integer. */
export function paiseToRupees(paise: number | string): number {
  const value = toBigDecimal(paise);
  if (!value.isInteger() || !Number.isSafeInteger(value.toNumber()))
    throw new Error(`Invalid paise amount: ${String(paise)}`);
  return value.dividedBy(100).toNumber();
}

/** True when a rupee amount has at most 2 decimal places, i.e. converts to paise without rounding. */
export function hasWholePaise(rupees: number | string): boolean {
  const value = toBigDecimal(rupees);
  return value.isFinite() && (value.decimalPlaces() ?? 0) <= 2;
}

/** Integer paise → user-facing text, e.g. 50000 → "₹500.00", 5000000 → "₹50,000.00" (Indian grouping). */
export function formatPaise(paise: number | string): string {
  return `₹${toBigDecimal(paise).dividedBy(100).toFormat(2, BigNumber.ROUND_HALF_UP, {
    decimalSeparator: '.',
    groupSeparator: ',',
    groupSize: 3,
    secondaryGroupSize: 2,
  })}`;
}
