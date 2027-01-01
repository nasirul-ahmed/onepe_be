import { PaymentStatus } from '@shared/enums/payment.enum';

export const SERVICE_ORDER_PROCESS_EVENT = 'service-order.process';
/** A recharge was refused because the plan's price is not the one the user saw (M11.9). For staff alerts only. */
export const PLAN_PRICE_MISMATCH_EVENT = 'plan.price_mismatch';

export interface PlanPriceMismatchEvent {
  planId: string;
  operatorId: string;
  circleId: string;
  planName: string | null;
  shownPaise: number;
  currentPaise: number;
  userId: string;
}

/** After the commit that made an order successful: `{ orderId }`. */
export const SERVICE_ORDER_SUCCEEDED_EVENT = 'service-order.succeeded';
/** After the commit that credited a top-up: `{ topupId }`. */
export const TOPUP_SUCCEEDED_EVENT = 'topup.succeeded';
/** After the commit that gave an order its final status, by the provider, the system or staff: `{ orderId }`. */
export const SERVICE_ORDER_SETTLED_EVENT = 'service-order.settled';
/** After the commit that credited, failed or refunded a top-up. Not for a checkout the user left without paying. */
export const TOPUP_SETTLED_EVENT = 'topup.settled';

export interface TopupSettledEvent {
  topupId: string;
  /** What this event is about. The row may have moved on: a failed top-up can still succeed. */
  status: PaymentStatus.SUCCESS | PaymentStatus.FAILED | PaymentStatus.REFUNDED;
}
