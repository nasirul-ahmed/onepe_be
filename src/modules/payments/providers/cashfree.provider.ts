import { AppConfigService } from '@configuration/app';
import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { CashfreeWebhookEvent } from '@shared/enums/cashfree.enum';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import { paiseToRupees, rupeesToPaise } from '@shared/helpers/money';
import { Cashfree, CFEnvironment } from 'cashfree-pg';
import { MonitoringService } from '../../monitoring';
import {
  CreatePayment,
  GatewayOrderError,
  GatewayOrderState,
  WebhookResult,
} from '../interfaces/payment-provider.interface';
import { BasePaymentProvider } from './base.provider';

const REQUEST_OPTIONS = { timeout: 20_000 };
/** Order states in which nobody can pay any more. */
const CLOSED_ORDER_STATES = ['EXPIRED', 'TERMINATED'];

@Injectable()
export class CashfreeProvider extends BasePaymentProvider {
  readonly gateway = PaymentGateway.CASHFREE;
  private readonly client: Cashfree;

  constructor(
    private readonly appConfig: AppConfigService,
    private readonly configService: PaymentsConfigService,
    private readonly monitoring: MonitoringService,
  ) {
    super();

    const isProduction = this.configService.getEnvironment('cashfree') === 'PRODUCTION';
    const environment = isProduction ? CFEnvironment.PRODUCTION : CFEnvironment.SANDBOX;

    // 7th argument XEnableErrorAnalytics defaults to true in cashfree-pg 5.x: the SDK then calls Sentry.init on
    // Cashfree's own Sentry project with 100% tracing and profiling, which instruments every request, SQL query
    // and Redis call in this process (measured 2.4x slower on authenticated routes) and may ship our traces to them.
    const enableErrorAnalytics = false;
    this.client = new Cashfree(
      environment,
      this.configService.cashfree.appId,
      this.configService.cashfree.secretKey,
      undefined,
      undefined,
      undefined,
      enableErrorAnalytics,
    );
  }

  async createOrder<T = any>(createPaymentDto: CreatePayment): Promise<T> {
    try {
      const request = {
        order_amount: paiseToRupees(createPaymentDto.amount), // Cashfree takes rupees; we hold paise
        order_currency: createPaymentDto.currency || Currency.INR,
        order_id: createPaymentDto.referenceId,
        customer_details: {
          customer_id: createPaymentDto.userId,
          customer_phone: createPaymentDto.phone, // Cashfree requires phone
          customer_email: createPaymentDto.customerEmail,
        },
        order_meta: {
          // Back to the top-up screen, which polls GET /wallet/topup/by-order/:order_id for the server's verdict.
          return_url: `${this.appConfig.frontedBaseURL}/home/wallet-topup?order_id={order_id}`,
          // Comma-separated Cashfree codes (cc, dc, nb, upi, app); omitted means every method on the account.
          ...(createPaymentDto.paymentMethods?.length
            ? { payment_methods: createPaymentDto.paymentMethods.join(',') }
            : {}),
        },
      };

      const response = await this.client
        .PGCreateOrder(
          request,
          undefined,
          createPaymentDto.idempotencyKey, // Cashfree answers a repeat with the same order instead of an error
          REQUEST_OPTIONS,
        )
        .catch((error) => {
          // Our reference is their order id, so a conflict means an earlier try did create it: use that order.
          if (error?.response?.status !== 409) throw error;
          return this.client.PGFetchOrder(createPaymentDto.referenceId, undefined, undefined, REQUEST_OPTIONS);
        });
      const order = response.data;

      // Not the whole order: it echoes customer_details (phone, email) and the payment_session_id.
      this.monitoring.info('Cashfree payment order created', {
        context: 'CashfreeProvider.createOrder',
        data: { orderId: order.order_id, orderStatus: order.order_status, amount: order.order_amount },
      });

      // return order as T;

      return {
        gatewayOrderId: order.order_id, // Cashfree uses order_id
        amount: createPaymentDto.amount, // paise
        currency: order.order_currency,
        paymentSessionId: order.payment_session_id, // what frontend needs for checkout
        gatewayResponse: order,
      } as T;
    } catch (error: any) {
      const _error: any = error?.response?.data || error.response?.data?.message || error.message;
      this.monitoring.error('Failed to create Cashfree order', {
        context: 'CashfreeProvider.createOrder',
        error: _error,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw GatewayOrderError.fromStatus('Cashfree could not create the order', error?.response?.status);
    }
  }

  async fetchOrderState(gatewayOrderId: string): Promise<GatewayOrderState> {
    const { data: order } = await this.client.PGFetchOrder(gatewayOrderId, undefined, undefined, REQUEST_OPTIONS);
    const { data: payments } = await this.client.PGOrderFetchPayments(
      gatewayOrderId,
      undefined,
      undefined,
      REQUEST_OPTIONS,
    );
    const paid = payments.find((payment) => String(payment.payment_status) === 'SUCCESS');
    if (paid) {
      // A refunded payment is still listed as SUCCESS; only the refunds show that the money went back.
      const { data: refunds } = await this.client.PGOrderFetchRefunds(
        gatewayOrderId,
        undefined,
        undefined,
        REQUEST_OPTIONS,
      );
      if (refunds.some((refund) => !['CANCELLED', 'FAILED'].includes(String(refund.refund_status)))) {
        return { closed: true, refunded: true };
      }
      return {
        closed: true,
        payment: {
          gatewayOrderId,
          gatewayPaymentId: String(paid.cf_payment_id),
          amount: rupeesToPaise(paid.payment_amount), // Cashfree reports rupees
          status: PaymentStatus.SUCCESS,
        },
      };
    }
    // Paid according to the order but not (yet) in its payments: no clear answer, so ask again later.
    if (order.order_status === 'PAID') throw new Error(`Cashfree order ${gatewayOrderId} is paid, payment not listed`);
    // A payment still in progress can succeed after the order has expired.
    const inProgress = payments.some((payment) => String(payment.payment_status) === 'PENDING');
    return { closed: CLOSED_ORDER_STATES.includes(order.order_status) && !inProgress, inProgress };
  }

  verifyWebhookSignature(signature: string, rawBody: Buffer<ArrayBufferLike>, timestamp?: string): boolean {
    if (!timestamp) {
      this.monitoring.warn('Cashfree webhook missing timestamp', {
        context: 'CashfreeProvider.verifyWebhookSignature',
      });
      return false;
    }

    try {
      // this.client.PGVerifyWebhookSignature(
      //   signature,
      //   rawBody.toString(),
      //   timestamp,
      // );

      const signedData = timestamp + rawBody.toString('utf8');

      const expected = this.hmac(this.configService.cashfree.secretKey, signedData, 'base64');

      const isValid = this.safeCompare(expected, signature);

      if (!isValid) {
        // Never log the expected or received signature: the expected one is derived from the secret key.
        this.monitoring.warn('Cashfree signature mismatch', {
          context: 'CashfreeProvider.verifyWebhookSignature',
          data: { timestamp, rawBodyLength: rawBody.length },
        });
      }

      return isValid;
    } catch (err) {
      return false;
    }
  }

  processWebhook(payload: any): WebhookResult | null {
    const { data, type } = payload;

    // Refund webhooks have no data.payment: the refund is in data.refund (or data.auto_refund).
    if (type === CashfreeWebhookEvent.REFUND_STATUS || type === CashfreeWebhookEvent.AUTO_REFUND_STATUS) {
      const refund = data.refund ?? data.auto_refund;
      return {
        gatewayPaymentId: refund.cf_payment_id == null ? '' : String(refund.cf_payment_id),
        gatewayOrderId: refund.order_id ?? data.order?.order_id,
        amount: rupeesToPaise(refund.refund_amount), // rupees refunded
        // A cancelled refund means the money stayed with us: nothing to settle.
        status: refund.refund_status === 'SUCCESS' ? PaymentStatus.REFUNDED : PaymentStatus.PENDING,
      };
    }

    if (!data?.payment) return null; // e.g. PAYMENT_CHARGES_WEBHOOK (fees): nothing for a top-up to settle

    return {
      gatewayPaymentId: data.payment.cf_payment_id.toString(),
      gatewayOrderId: data.order.order_id,
      amount: rupeesToPaise(data.payment.payment_amount), // Cashfree reports rupees
      status: this.mapWebhookEventToStatus(type),
    };
  }

  private mapWebhookEventToStatus(eventType: string): PaymentStatus {
    // USER_DROPPED is not an outcome: the user left the checkout but can still pay the same order, so it maps to
    // "no change" (PENDING). Unknown events do the same instead of becoming a final FAILED.
    const statusMap: Partial<Record<CashfreeWebhookEvent, PaymentStatus>> = {
      [CashfreeWebhookEvent.PAYMENT_SUCCESS]: PaymentStatus.SUCCESS,
      [CashfreeWebhookEvent.PAYMENT_FAILED]: PaymentStatus.FAILED,
      [CashfreeWebhookEvent.PAYMENT_USER_DROPPED]: PaymentStatus.PENDING,
    };

    const status = statusMap[eventType as keyof typeof statusMap];

    if (!status) {
      this.monitoring.warn('Unknown Cashfree webhook event type', {
        context: 'CashfreeProvider.mapWebhookEventToStatus',
        data: { eventType },
      });
      return PaymentStatus.PENDING;
    }

    return status;
  }
}
