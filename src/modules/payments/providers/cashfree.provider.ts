import { Injectable } from '@nestjs/common';
import { generateUUid } from '@shared/helpers/utils';
import * as crypto from 'crypto';
import { MonitoringService } from '../../monitoring';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { BasePaymentProvider } from './base-payment.provider';

@Injectable()
export class CashfreeProvider extends BasePaymentProvider {
  private readonly cashfree: any;
  private readonly baseUrl: string;

  constructor(private readonly monitoringService: MonitoringService) {
    super();
    // Cashfree SDK initialization would go here
    this.baseUrl = process.env.CASHFREE_BASE_URL || 'https://api.cashfree.com';
  }

  async createPayment(createPaymentDto: CreatePaymentDto): Promise<any> {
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

      // In a real implementation, you would make API calls to Cashfree
      const response = await fetch(`${this.baseUrl}/api/v1/order/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': process.env.CASHFREE_APP_ID,
          'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        },
        body: JSON.stringify(orderData),
      });

      const order = await response.json();

      if (!response.ok) {
        throw new Error(order.message || 'Failed to create Cashfree order');
      }

      this.monitoringService.info('Cashfree payment order created', {
        context: 'CashfreeProvider',
        data: { orderId: order.order_id, transactionId: createPaymentDto.transactionId },
      });

      return order;
    } catch (error) {
      this.monitoringService.error('Failed to create Cashfree order', {
        context: 'CashfreeProvider',
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  async verifyPayment(paymentId: string): Promise<any> {
    try {
      const response = await fetch(`${this.baseUrl}/api/v1/order/${paymentId}`, {
        method: 'GET',
        headers: {
          'x-client-id': process.env.CASHFREE_APP_ID,
          'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        },
      });

      const payment = await response.json();

      if (!response.ok) {
        throw new Error(payment.message || 'Failed to verify Cashfree payment');
      }

      return payment;
    } catch (error) {
      this.monitoringService.error('Failed to verify Cashfree payment', {
        context: 'CashfreeProvider',
        error: error.message,
        data: { paymentId },
      });
      throw error;
    }
  }

  async processWebhook(webhookData: ProcessWebhookDto): Promise<any> {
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

      return event;
    } catch (error) {
      this.monitoringService.error('Failed to process Cashfree webhook', {
        context: 'CashfreeProvider',
        error: error.message,
      });
      throw error;
    }
  }

  async refundPayment(paymentId: string, amount: number, reason?: string): Promise<any> {
    try {
      const refundData = {
        refund_amount: amount,
        refund_note: reason || 'Customer refund',
        refund_id: `refund_${Date.now()}`,
      };

      const response = await fetch(`${this.baseUrl}/api/v1/order/${paymentId}/refund`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': process.env.CASHFREE_APP_ID,
          'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        },
        body: JSON.stringify(refundData),
      });

      const refund = await response.json();

      if (!response.ok) {
        throw new Error(refund.message || 'Failed to process Cashfree refund');
      }

      this.monitoringService.info('Cashfree refund processed', {
        context: 'CashfreeProvider',
        data: { paymentId, refundId: refund.refund_id, amount, reason },
      });

      return refund;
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
