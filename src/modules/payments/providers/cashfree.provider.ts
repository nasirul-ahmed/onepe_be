import { AppConfigService } from '@configuration/app';
import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { CashfreeWebhookEvent } from '@shared/enums/cashfree.enum';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import { paiseToRupees, rupeesToPaise } from '@shared/helpers/money';
import { Cashfree, CFEnvironment } from 'cashfree-pg';
import { MonitoringService } from '../../monitoring';
import { CreatePayment, WebhookResult } from '../interfaces/payment-provider.interface';
import { BasePaymentProvider } from './base.provider';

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
        },
      };

      const response = await this.client.PGCreateOrder(request);
      const order = response.data;

      this.monitoring.info('Cashfree payment order created, provider response ===>', {
        context: 'CashfreeProvider.createOrder',
        data: { ...order },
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
      throw _error;
    }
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
        this.monitoring.warn('Cashfree signature mismatch', {
          // context: 'CashfreeProvider.verifyWebhookSignature',
          data: {
            expected: expected,
            received: signature,
            timestamp,
            rawBodyLength: rawBody.length,
          },
        });
      }

      return isValid;
    } catch (err) {
      return false;
    }
  }

  processWebhook(payload: any): WebhookResult {
    const { data, type } = payload;

    return {
      gatewayPaymentId: data.payment.cf_payment_id.toString(),
      gatewayOrderId: data.order.order_id,
      amount: rupeesToPaise(data.payment.payment_amount), // Cashfree reports rupees
      status: this.mapWebhookEventToStatus(type),
    };
  }

  private mapWebhookEventToStatus(eventType: string): PaymentStatus {
    // TODO: in future we may need to add more events types/status
    const statusMap: Record<CashfreeWebhookEvent, PaymentStatus> = {
      [CashfreeWebhookEvent.PAYMENT_SUCCESS]: PaymentStatus.SUCCESS,
      [CashfreeWebhookEvent.PAYMENT_FAILED]: PaymentStatus.FAILED,
      [CashfreeWebhookEvent.PAYMENT_USER_DROPPED]: PaymentStatus.FAILED,
      [CashfreeWebhookEvent.PAYMENT_REFUND]: PaymentStatus.REFUNDED,
    };

    const status = statusMap[eventType as CashfreeWebhookEvent];

    if (!status) {
      this.monitoring.warn('Unknown Cashfree webhook event type', {
        context: 'CashfreeProvider.mapWebhookEventToStatus',
        data: { eventType },
      });
      return PaymentStatus.FAILED;
    }

    return status;
  }
}
