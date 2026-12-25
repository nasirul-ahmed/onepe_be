import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';

export interface CreatePayment {
  referenceId: string;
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

export interface IPaymentProvider {
  readonly gateway: PaymentGateway;

  createOrder(dto: CreatePayment): Promise<CreateOrderResult>;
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
