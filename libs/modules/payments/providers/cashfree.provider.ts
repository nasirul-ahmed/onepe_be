import { AppConfigService } from '@configuration/app';
import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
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

    this.client = new Cashfree(environment, this.configService.cashfree.appId, this.configService.cashfree.secretKey);
  }

  async createOrder<T = any>(createPaymentDto: CreatePayment): Promise<T> {
    try {
      const request = {
        order_amount: createPaymentDto.amount,
        order_currency: createPaymentDto.currency || Currency.INR,
        order_id: createPaymentDto.referenceId,
        customer_details: {
          customer_id: createPaymentDto.userId,
          customer_phone: createPaymentDto.phone, // Cashfree requires phone
          customer_email: createPaymentDto.customerEmail,
        },
        order_meta: {
          return_url: `${this.appConfig.frontedBaseURL}/home/verify?order_id={order_id}`, // TODO: need to update url match with frontend url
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
        amount: createPaymentDto.amount,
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
        // context: 'CashfreeProvider.verifyWebhookSignature',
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
    console.log("webhook raw payload from cashfree", payload);
    const { data, type } = payload;
    const order = data.order;
    const payment = data.payment;

    const statusMap: Record<string, PaymentStatus> = {
      PAYMENT_SUCCESS: PaymentStatus.SUCCESS,
      PAYMENT_FAILED: PaymentStatus.FAILED,
      PAYMENT_USER_DROPPED: PaymentStatus.FAILED,
      PAYMENT_REFUND: PaymentStatus.REFUNDED,
    };

    return {
      gatewayPaymentId: payment.cf_payment_id.toString(),
      gatewayOrderId: order.order_id,
      amount: payment.payment_amount,
      status: statusMap[type] ?? PaymentStatus.FAILED,
    };
  }
}
