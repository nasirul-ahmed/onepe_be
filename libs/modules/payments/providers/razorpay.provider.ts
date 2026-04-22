import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import Razorpay from 'razorpay';
import { MonitoringService } from '../../monitoring';
import { CreateOrderDto } from '../dto/create-payment.dto';
import { WebhookResult } from '../interfaces/payment-provider.interface';
import { BasePaymentProvider } from './base.provider';

@Injectable()
export class RazorpayProvider extends BasePaymentProvider {
  readonly gateway = PaymentGateway.RAZORPAY;
  private readonly client: Razorpay;

  constructor(
    private readonly configService: PaymentsConfigService,
    private readonly monitoringService: MonitoringService,
  ) {
    super();
    this.client = new Razorpay({
      key_id: this.configService.razorpay.keyId,
      key_secret: this.configService.razorpay.keySecret,
    });
  }

  async createOrder<T = any>(createPaymentDto: CreateOrderDto): Promise<T> {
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

      const order = await this.client.orders.create(options);

      this.monitoringService.info('Razorpay payment order created', {
        context: RazorpayProvider.name,
        data: { orderId: order.id, transactionId: createPaymentDto.transactionId },
      });

      return order as T;
    } catch (error: any) {
      this.monitoringService.error('Failed to create Razorpay order', {
        context: RazorpayProvider.name,
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  verifyWebhookSignature(signature: string, rawBody: string): boolean {
    const expected = this.hmac(this.configService.razorpay.webhookSecret, rawBody, 'hex');
    return this.safeCompare(expected, signature);
  }

  processWebhook(payload: any): WebhookResult {
    const payment = payload.payload.payment.entity;
    return {
      gatewayPaymentId: payment.id,
      gatewayOrderId: payment.order_id,
      amount: payment.amount / 100, // paise → rupees
      status: payment.status === 'captured' ? PaymentStatus.SUCCESS : PaymentStatus.FAILED,
    };
  }
}
