import { Injectable } from '@nestjs/common';
import { generateUUid } from '@shared/helpers/utils';
import { HttpRequestOptions, MethodsEnum } from '@shared/http-request';
import * as crypto from 'crypto';
import { PaymentsConfigService } from 'src/configuration/payments';
import { MonitoringService } from '../../monitoring';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { BasePaymentProvider } from './base-payment.provider';

@Injectable()
export class CashfreeProvider extends BasePaymentProvider {
  private readonly cashfree: any;

  constructor(
    private readonly monitoringService: MonitoringService,
    private readonly configService: PaymentsConfigService,
  ) {
    super();
  }

  async createPayment<T = any>(createPaymentDto: CreatePaymentDto): Promise<T> {
    try {
      const receipt = createPaymentDto.receipt || generateUUid();

      // This is a simplified implementation - actual implementation would use Cashfree SDK
      const orderData = {
        order_amount: createPaymentDto.amount,
        order_currency: createPaymentDto.currency || 'INR',
        order_id: receipt,
        customer_details: {
          customer_id: createPaymentDto.userId,
        },
        order_meta: {
          return_url: createPaymentDto.callbackUrl,
          notify_url: createPaymentDto.webhookUrl,
        },
      };

      const httpRequestOptions = new HttpRequestOptions({
        url: `${this.configService.cashfree.baseUrl}/api/v1/order/create`,
        method: MethodsEnum.POST,
        body: orderData,
      });

      httpRequestOptions.addHeaders({
        'Content-Type': 'application/json',
        'x-client-id': this.configService.cashfree.appId,
        'x-client-secret': this.configService.cashfree.secretKey,
      });

      const { body: order } = await this.requestJson<typeof orderData, { order_id: string }>({ httpRequestOptions });

      if (!order) {
        throw new Error('Failed to create Cashfree order');
      }

      this.monitoringService.info('Cashfree payment order created', {
        context: 'CashfreeProvider',
        data: { orderId: order.order_id, transactionId: createPaymentDto.transactionId },
      });

      return order as T;
    } catch (error) {
      this.monitoringService.error('Failed to create Cashfree order', {
        context: 'CashfreeProvider',
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  async verifyPayment<T = any>(paymentId: string): Promise<T> {
    try {
      const httpRequestOptions = new HttpRequestOptions({
        method: MethodsEnum.GET,
        url: `${this.configService.cashfree.baseUrl}/api/v1/order/${paymentId}`,
      });

      httpRequestOptions.addHeaders({
        'x-client-id': this.configService.cashfree.appId,
        'x-client-secret': this.configService.cashfree.secretKey,
      });

      const response = await this.requestJson<any, any>({ httpRequestOptions });

      if (!response.success) {
        throw new Error(response.message || 'Failed to verify Cashfree payment');
      }

      return response.body as T;
    } catch (error) {
      this.monitoringService.error('Failed to verify Cashfree payment', {
        context: 'CashfreeProvider',
        error: error.message,
        data: { paymentId },
      });
      throw error;
    }
  }

  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T> {
    try {
      // Verify webhook signature for Cashfree
      const generatedSignature = crypto
        .createHmac('sha256', process.env.CASHFREE_WEBHOOK_SECRET)
        .update(webhookData.rawBody)
        .digest('base64');

      if (generatedSignature !== webhookData.signature) {
        this.monitoringService.warn('Invalid Cashfree webhook signature', {
          context: 'CashfreeProvider',
          data: { receivedSignature: webhookData.signature },
        });
        throw new Error('Invalid webhook signature');
      }

      const event = webhookData.payload;

      this.monitoringService.info('Cashfree webhook processed', {
        context: 'CashfreeProvider',
        data: { orderId: event.orderId, paymentStatus: event.paymentStatus },
      });

      return event as T;
    } catch (error) {
      this.monitoringService.error('Failed to process Cashfree webhook', {
        context: 'CashfreeProvider',
        error: error.message,
      });
      throw error;
    }
  }

  async refundPayment<T = any>(paymentId: string, amount: number, reason?: string): Promise<T> {
    try {
      const refundData = {
        refund_amount: amount,
        refund_note: reason || 'Customer refund',
        refund_id: `refund_${Date.now()}`,
      };

      const httpRequestOptions = new HttpRequestOptions({
        url: `${this.configService.cashfree.baseUrl}/api/v1/refund/${paymentId}`,
        method: MethodsEnum.POST,
        body: refundData,
      });

      httpRequestOptions.addHeaders({
        'Content-Type': 'application/json',
        'x-client-id': this.configService.cashfree.appId,
        'x-client-secret': this.configService.cashfree.secretKey,
      });

      const refundResponse = await this.requestJson<typeof refundData, { refund_id: string }>({ httpRequestOptions });

      if (!refundResponse) {
        throw new Error(refundResponse.message || 'Failed to process Cashfree refund');
      }

      this.monitoringService.info('Cashfree refund processed', {
        context: 'CashfreeProvider',
        data: { paymentId, refundId: refundResponse.body.refund_id, amount, reason },
      });

      return refundResponse.body as T;
    } catch (error) {
      this.monitoringService.error('Failed to process Cashfree refund', {
        context: 'CashfreeProvider',
        error: error.message,
        data: { paymentId },
      });
      throw error;
    }
  }
}
