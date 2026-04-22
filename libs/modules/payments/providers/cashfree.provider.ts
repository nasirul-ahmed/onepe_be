import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { Cashfree, CFEnvironment } from 'cashfree-pg';
import dayjs from 'dayjs';
import { MonitoringService } from '../../monitoring';
import { CreateOrderDto } from '../dto/create-payment.dto';
import { WebhookResult } from '../interfaces/payment-provider.interface';
import { BasePaymentProvider } from './base.provider';

@Injectable()
export class CashfreeProvider extends BasePaymentProvider {
  readonly gateway = PaymentGateway.CASHFREE;
  private readonly client: Cashfree;

  constructor(
    private readonly configService: PaymentsConfigService,
    private readonly monitoringService: MonitoringService,
  ) {
    super();

    const isProduction = this.configService.getEnvironment('cashfree') === 'PRODUCTION';
    const environment = isProduction ? CFEnvironment.PRODUCTION : CFEnvironment.SANDBOX;

    this.client = new Cashfree(environment, this.configService.cashfree.appId, this.configService.cashfree.secretKey);
  }

  async createOrder<T = any>(createPaymentDto: CreateOrderDto): Promise<T> {
    try {
      const request = {
        order_amount: createPaymentDto.amount,
        order_currency: createPaymentDto.currency || 'INR',
        order_id: createPaymentDto.transactionId, // Using your ID as Cashfree's Order ID
        customer_details: {
          customer_id: createPaymentDto.userId,
          customer_phone: createPaymentDto.customerPhone || '9999999999', // Cashfree requires phone
          customer_email: createPaymentDto.customerEmail || 'test@example.com',
        },
        order_meta: {
          return_url: `${this.configService.cashfree.baseUrl}/payment/verify?order_id={order_id}`,
        },
      };

      const response = await this.client.PGCreateOrder(request);
      const order = response.data;

      this.monitoringService.info('Cashfree payment order created', {
        context: 'CashfreeProvider',
        data: { orderId: order.cf_order_id, transactionId: createPaymentDto.transactionId },
      });

      return order as T;
    } catch (error: any) {
      this.monitoringService.error('Failed to create Cashfree order', {
        context: 'CashfreeProvider',
        error: error.response?.data?.message || error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  verifyWebhookSignature(signature: string, rawBody: string, timestamp?: string): boolean {
    try {
      this.client.PGVerifyWebhookSignature(
        signature,
        rawBody,
        timestamp ? `${dayjs(timestamp).unix()}` : `${dayjs().unix()}`,
      );
      return true;
    } catch (err) {
      return false;
    }
  }

  processWebhook(payload: any): WebhookResult {
    const { data } = payload;
    const order = data.order;
    const payment = data.payment;

    return {
      gatewayPaymentId: payment.cf_payment_id.toString(),
      gatewayOrderId: order.order_id,
      amount: payment.payment_amount,
      status: payment.payment_status === 'SUCCESS' ? PaymentStatus.SUCCESS : PaymentStatus.FAILED,
    };
  }
}
