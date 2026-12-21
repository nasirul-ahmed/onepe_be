import BigNumber from 'bignumber.js';
import { toBigDecimal } from './arithmetic';

/**
 * Rupees (the `decimal(10,2)` columns: `mobile_plans.amount`, `service_orders.amount`) → integer paise
 * (the wallet domain's `bigint` columns). Convert once, at the edge; never pass a rupee value into a
 * wallet method. Floats are not used: 55.1 * 100 is 5509.999999999999 in JS.
 */
export function rupeesToPaise(rupees: number | string): number {
  return toBigDecimal(rupees).times(100).integerValue(BigNumber.ROUND_HALF_UP).toNumber();
}
