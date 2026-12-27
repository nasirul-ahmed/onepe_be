import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';

/**
 * Creating a gateway order failed. `refused` is true only when the gateway answered with a definite no, so no order
 * exists. A timeout or a gateway fault is not a no: the order may exist, and the top-up must stay pending.
 */
export class GatewayOrderError extends Error {
  constructor(
    message: string,
    readonly refused: boolean,
  ) {
    super(message);
  }

  /** 4xx means refused, except the answers that say nothing about the order: timeout, conflict, too many requests. */
  static fromStatus(message: string, status: number | undefined): GatewayOrderError {
    const refused = !!status && status >= 400 && status < 500 && ![408, 409, 425, 429].includes(status);
    return new GatewayOrderError(message, refused);
  }
}

export interface CreatePayment {
  referenceId: string;
  /** Our top-up id. The same on every repeat, for gateways that can recognise one. */
  idempotencyKey?: string;
  transactionId?: string;
  userId: string;
  /** PAISE. Adapters convert to whatever unit their gateway expects. */
  amount: number;
  gateway: PaymentGateway;
  currency?: Currency;
  description?: string;
  receipt?: string;
  callbackUrl?: string;
  webhookUrl?: string;
  customerPhone?: string;
  customerEmail?: string;
  phone?: string;
  /** Checkout methods to offer (CMS gateway config). Empty or missing: all. Only Cashfree enforces it. */
  paymentMethods?: string[];
}
export interface CreateOrderResult {
  key: string;
  gatewayOrderId: string;
  /** PAISE. */
  amount: number | string;
  currency: string;
  gatewayResponse: Record<string, unknown>;
  paymentSessionId?: string;
}

export interface WebhookResult {
  gatewayPaymentId: string;
  gatewayOrderId: string;
  /** PAISE, as paid according to the gateway. */
  amount: number;
  status: PaymentStatus;
}

/** What the gateway says about one of our orders when asked (M12.1). */
export interface GatewayOrderState {
  /** A payment that succeeded, in the same shape a webhook reports it. */
  payment?: WebhookResult;
  /** True when the order can't be paid any more (expired or cancelled). */
  closed: boolean;
  /** True while a payment attempt is still undecided at the gateway. */
  inProgress?: boolean;
  /** True when all or part of a payment went back to the customer, or is on its way. Never credited: a person decides. */
  refunded?: boolean;
}

export interface IPaymentProvider {
  readonly gateway: PaymentGateway;

  /** Throws GatewayOrderError. A repeat with the same referenceId must not lead to a second payable order. */
  createOrder(dto: CreatePayment): Promise<CreateOrderResult>;
  /** Asks the gateway about an order, for when its webhook never came. Throws when there is no clear answer. */
  fetchOrderState(gatewayOrderId: string): Promise<GatewayOrderState>;
  /** `eventId` is the delivery's event/idempotency header, for gateways that sign it (demo). */
  verifyWebhookSignature(
    signature: string,
    rawBody: Buffer<ArrayBufferLike>,
    timestamp?: string,
    eventId?: string,
  ): boolean;
  /**
   * The outcome a signed webhook reports, or null for a validly signed event this service does not act on (e.g.
   * Cashfree's charges webhook). Null is acknowledged, not rejected: a 4xx would make the gateway retry it forever and
   * can get the endpoint disabled, which would also stop the credits. Throw only for a payload that is malformed.
   */
  processWebhook(payload: unknown): WebhookResult | null;
}
