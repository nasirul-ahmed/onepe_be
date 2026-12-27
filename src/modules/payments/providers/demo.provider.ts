import { PaymentsConfigService } from '@configuration/payments';
import { MonitoringService } from '@modules/monitoring';
import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import {
  CreateOrderResult,
  CreatePayment,
  GatewayOrderState,
  WebhookResult,
} from '../interfaces/payment-provider.interface';
import { BasePaymentProvider } from './base.provider';

/** Outcomes a demo webhook can carry. */
export type DemoPaymentOutcome = 'success' | 'failed' | 'pending';

/**
 * Statuses a demo webhook body can carry. `refunded` is webhook-only (not offered by /demo/payments/:id/complete):
 * it lets a hand-signed webhook exercise the refund rules the way a real gateway would.
 */
export type DemoWebhookStatus = DemoPaymentOutcome | 'refunded';

/** Body of a demo webhook. Amounts are PAISE, like every other value in the wallet domain. */
export interface DemoWebhookPayload {
  event: `payment.${DemoWebhookStatus}`;
  data: {
    orderId: string;
    paymentId: string;
    amount: number;
    status: DemoWebhookStatus;
  };
}

/**
 * Headers of a demo webhook. Signature = hex HMAC-SHA256(DEMO_WEBHOOK_SECRET, `${timestamp}.${eventId}.${rawBody}`).
 * The event id is signed because it is the Postgres dedupe key: an unsigned one could be swapped on a replay.
 */
export const DEMO_WEBHOOK_HEADERS = {
  signature: 'x-demo-signature',
  timestamp: 'x-demo-timestamp',
  eventId: 'x-demo-event-id',
} as const;

/** A demo webhook older or newer than this is rejected, like a replayed real one. */
const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;

const STATUS_BY_OUTCOME: Record<DemoWebhookStatus, PaymentStatus> = {
  success: PaymentStatus.SUCCESS,
  failed: PaymentStatus.FAILED,
  pending: PaymentStatus.PENDING,
  refunded: PaymentStatus.REFUNDED,
};

/**
 * Simulated payment gateway, for local demos and tests with no real credentials.
 *
 * It only creates orders and verifies/parses webhooks. Money still moves exclusively through
 * PaymentsService.handleWebhook — the same signature check, Postgres event dedupe, lock and single wallet
 * credit as Cashfree and Razorpay. PaymentProviderFactory loads it only when PAYMENTS_DEMO_ENABLED=true and
 * NODE_ENV is not production.
 */
@Injectable()
export class DemoPaymentProvider extends BasePaymentProvider {
  readonly gateway = PaymentGateway.DEMO;

  constructor(
    private readonly configService: PaymentsConfigService,
    private readonly monitoring: MonitoringService,
  ) {
    super();
  }

  async createOrder(dto: CreatePayment): Promise<CreateOrderResult> {
    const gatewayOrderId = `demo_${dto.referenceId}`;

    this.monitoring.info('Demo payment order created', {
      context: 'DemoPaymentProvider.createOrder',
      data: { gatewayOrderId, amount: dto.amount },
    });

    return {
      key: 'demo',
      gatewayOrderId,
      amount: dto.amount, // paise, unchanged
      currency: dto.currency || Currency.INR,
      gatewayResponse: { simulated: true, gatewayOrderId, amount: dto.amount },
    };
  }

  /** Nothing is stored for a demo order: its only outcome is the webhook the tester sends. */
  async fetchOrderState(): Promise<GatewayOrderState> {
    return { closed: false };
  }

  /** Used by the demo completion endpoint to sign a webhook exactly as an external sender would. */
  sign(rawBody: string, timestamp: string, eventId: string): string {
    return this.hmac(this.secret(), `${timestamp}.${eventId}.${rawBody}`, 'hex');
  }

  /** `eventId` (x-demo-event-id) is required and covered by the signature. */
  verifyWebhookSignature(
    signature: string,
    rawBody: Buffer<ArrayBufferLike>,
    timestamp?: string,
    eventId?: string,
  ): boolean {
    if (!signature || !timestamp || !rawBody || !eventId) return false;

    const sentAt = Number(timestamp);
    if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > TIMESTAMP_TOLERANCE_MS) {
      this.monitoring.warn('Demo webhook timestamp outside tolerance', {
        context: 'DemoPaymentProvider.verifyWebhookSignature',
      });
      return false;
    }

    return this.safeCompare(this.sign(rawBody.toString('utf8'), timestamp, eventId), signature);
  }

  processWebhook(payload: unknown): WebhookResult {
    const body = payload as Partial<DemoWebhookPayload> | undefined;
    const data = body?.data;
    const status =
      data?.status && Object.prototype.hasOwnProperty.call(STATUS_BY_OUTCOME, data.status)
        ? STATUS_BY_OUTCOME[data.status]
        : undefined;

    // Reject anything malformed outright. Mapping an unknown status to FAILED would turn a bad message into a
    // terminal money decision.
    if (!data?.orderId || !data.paymentId || !status || !Number.isSafeInteger(data.amount) || data.amount <= 0) {
      throw new NotValidClientError({
        context: 'DemoPaymentProvider.processWebhook',
        code: ErrorCodes.INVALID_REQUEST,
        message: 'Malformed demo webhook payload',
      });
    }

    return {
      gatewayOrderId: data.orderId,
      gatewayPaymentId: data.paymentId,
      amount: data.amount,
      status,
    };
  }

  private secret(): string {
    // The factory refuses to load this provider without a secret; this guards direct misuse.
    const secret = this.configService.demo?.webhookSecret;
    if (!secret) throw new Error('DEMO_WEBHOOK_SECRET is not set');
    return secret;
  }
}
