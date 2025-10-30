import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import Razorpay from 'razorpay';
import { PaymentsConfigService } from 'src/configuration/payments';
import { MonitoringService } from '../../monitoring';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { BasePaymentProvider } from './base-payment.provider';

@Injectable()
export class RazorpayProvider extends BasePaymentProvider {
  private razorpay: Razorpay;

  constructor(
    private readonly monitoringService: MonitoringService,
    private readonly configService: PaymentsConfigService,
  ) {
    super();
    this.razorpay = new Razorpay({
      key_id: this.configService.razorpay.keyId,
      key_secret: this.configService.razorpay.keySecret,
    });
  }

  async createPayment<T = any>(createPaymentDto: CreatePaymentDto): Promise<T> {
    try {
      const options = {
        amount: createPaymentDto.amount * 100, // Convert to paise
        currency: createPaymentDto.currency || 'INR',
        receipt: createPaymentDto.receipt,
        notes: {
          transactionId: createPaymentDto.transactionId,
          userId: createPaymentDto.userId,
        },
      };

      const order = await this.razorpay.orders.create(options);

      this.monitoringService.info('Razorpay payment order created', {
        context: 'RazorpayProvider',
        data: { orderId: order.id, transactionId: createPaymentDto.transactionId },
      });

      return order as T;
    } catch (error) {
      this.monitoringService.error('Failed to create Razorpay order', {
        context: 'RazorpayProvider',
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  async verifyPayment<T = any>(paymentId: string): Promise<T> {
    try {
      const payment = await this.razorpay.payments.fetch(paymentId);
      return payment as T;
    } catch (error) {
      this.monitoringService.error('Failed to verify Razorpay payment', {
        context: 'RazorpayProvider',
        error: error.message,
        data: { paymentId },
      });
      throw error;
    }
  }

  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T> {
    try {
      // Verify webhook signature
      const expectedSignature = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
        .update(webhookData.rawBody)
        .digest('hex');

      if (expectedSignature !== webhookData.signature) {
        this.monitoringService.warn('Invalid Razorpay webhook signature', {
          context: 'RazorpayProvider',
          data: { receivedSignature: webhookData.signature },
        });
        throw new Error('Invalid webhook signature');
      }

      const event = webhookData.payload;

      this.monitoringService.info('Razorpay webhook processed', {
        context: 'RazorpayProvider',
        data: { event: event.event, paymentId: event.payload.payment?.entity?.id },
      });

      return event as T;
    } catch (error) {
      this.monitoringService.error('Failed to process Razorpay webhook', {
        context: 'RazorpayProvider',
        error: error.message,
      });
      throw error;
    }
  }

  async refundPayment<T = any>(paymentId: string, amount: number): Promise<T> {
    try {
      const refund = await this.razorpay.payments.refund(paymentId, {
        amount: amount * 100, // Convert to paise
      });

      this.monitoringService.info('Razorpay refund processed', {
        context: 'RazorpayProvider',
        data: { paymentId, refundId: refund.id },
      });

      return refund as T;
    } catch (error) {
      this.monitoringService.error('Failed to process Razorpay refund', {
        context: 'RazorpayProvider',
        error: error.message,
        data: { paymentId },
      });
      throw error;
    }
  }
}
