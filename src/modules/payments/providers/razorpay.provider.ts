import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import Razorpay from 'razorpay';
import { Orders } from 'razorpay/dist/types/orders';
import { MonitoringService } from '../../monitoring';
import {
  CreatePayment,
  GatewayOrderError,
  GatewayOrderState,
  WebhookResult,
} from '../interfaces/payment-provider.interface';
import { BasePaymentProvider } from './base.provider';

/** The SDK sets no timeout of its own. Without a limit one hung connection would hold up every other top-up. */
const REQUEST_TIMEOUT_MS = 20_000;

@Injectable()
export class RazorpayProvider extends BasePaymentProvider {
  readonly gateway = PaymentGateway.RAZORPAY;
  private _client?: Razorpay;

  constructor(
    private readonly configService: PaymentsConfigService,
    private readonly monitoringService: MonitoringService,
  ) {
    super();
  }

  /**
   * Built on first use. The SDK throws on an empty key_id at construction, which used to abort app boot whenever
   * Razorpay was unconfigured, even though the factory never registers it then.
   */
  private get client(): Razorpay {
    this._client ??= new Razorpay({
      key_id: this.configService.razorpay.keyId,
      key_secret: this.configService.razorpay.keySecret,
    });
    return this._client;
  }

  private async withTimeout<T>(request: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Razorpay did not answer in time')), REQUEST_TIMEOUT_MS);
    });
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
  }

  async createOrder<T = any>(createPaymentDto: CreatePayment): Promise<T> {
    try {
      const options = {
        amount: createPaymentDto.amount, // already integer paise, which Razorpay expects
        currency: createPaymentDto.currency || Currency.INR,
        receipt: createPaymentDto.receipt,
        notes: {
          referenceId: createPaymentDto.referenceId,
          userId: createPaymentDto.userId,
        },
      };

      const order: Orders.RazorpayOrder = await this.client.orders.create(options);

      this.monitoringService.info('Razorpay payment order created', {
        context: RazorpayProvider.name,
        data: { orderId: order.id, transactionId: createPaymentDto.transactionId, amount: order.amount },
      });

      const returnData = {
        key: this.configService.razorpay.keyId,
        gatewayOrderId: order.id,
        amount: Number(order.amount), // paise
        currency: order.currency as Currency,
        gatewayResponse: order,
      };

      return returnData as T;
    } catch (error: any) {
      this.monitoringService.error('Failed to create Razorpay order', {
        context: RazorpayProvider.name,
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw GatewayOrderError.fromStatus('Razorpay could not create the order', error?.statusCode);
    }
  }

  /** Razorpay orders never expire, so `closed` only follows a payment. */
  async fetchOrderState(gatewayOrderId: string): Promise<GatewayOrderState> {
    const { items } = await this.withTimeout(this.client.orders.fetchPayments(gatewayOrderId));
    // A fully refunded payment is `refunded`; a partly refunded one stays `captured`.
    if (items.some((payment) => payment.status === 'refunded' || Number(payment.amount_refunded) > 0)) {
      return { closed: true, refunded: true };
    }
    const paid = items.find((payment) => payment.status === 'captured');
    if (!paid) return { closed: false, inProgress: items.some((payment) => payment.status === 'authorized') };
    return {
      closed: true,
      payment: {
        gatewayOrderId,
        gatewayPaymentId: paid.id,
        amount: Number(paid.amount), // Razorpay reports paise
        status: PaymentStatus.SUCCESS,
      },
    };
  }

  verifyWebhookSignature(signature: string, rawBody: Buffer<ArrayBufferLike>): boolean {
    const expected = this.hmac(this.configService.razorpay.webhookSecret, rawBody, 'hex');
    return this.safeCompare(expected, signature);
  }

  processWebhook(payload: any): WebhookResult | null {
    const event: string = payload?.event ?? '';
    const payment = payload?.payload?.payment?.entity;

    // refund.* bodies carry the refund and the payment; only the payment has order_id. A partial refund leaves the
    // payment `captured`, so the event name, not the payment status, says it is a refund.
    if (!payment) return null; // order.*, settlement.*, ...: nothing for a top-up to settle

    if (!payment.order_id) {
      // A payment not made against one of our orders (e.g. a payment link): acknowledged, never retried forever.
      this.monitoringService.warn('Razorpay webhook for a payment without an order — ignored', {
        context: 'RazorpayProvider.processWebhook',
        data: { event, paymentId: payment.id },
      });
      return null;
    }

    if (event.startsWith('refund.')) {
      const refund = payload.payload.refund.entity;
      return {
        gatewayPaymentId: payment.id,
        gatewayOrderId: payment.order_id,
        amount: Number(refund.amount), // paise refunded
        // Only a processed refund has left us. created / speed_changed are not final, and failed means it never will.
        status: event === 'refund.processed' ? PaymentStatus.REFUNDED : PaymentStatus.PENDING,
      };
    }

    return {
      gatewayPaymentId: payment.id,
      gatewayOrderId: payment.order_id,
      amount: Number(payment.amount), // Razorpay reports paise
      status: RazorpayProvider.toStatus(payment.status),
    };
  }

  /**
   * Only `captured` (money taken) and `failed` are outcomes. `authorized` is not: the payment can still be
   * captured or auto-refunded, so it, and anything unknown, means "no change yet" rather than a final FAILED.
   */
  private static toStatus(status: string): PaymentStatus {
    if (status === 'captured') return PaymentStatus.SUCCESS;
    if (status === 'failed') return PaymentStatus.FAILED;
    return PaymentStatus.PENDING;
  }
}
