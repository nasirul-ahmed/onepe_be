import { Injectable, Logger } from '@nestjs/common';
import { PaymentStatus } from '@shared/enums/payment.enum';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { BasePaymentProvider } from './base-payment.provider';

interface DemoPaymentResponse {
  success: boolean;
  paymentId: string;
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  gatewayResponse?: any;
  error?: string;
}

interface DemoVerificationResponse {
  success: boolean;
  paymentId: string;
  orderId: string;
  amount: number;
  status: PaymentStatus;
  verified: boolean;
  gatewayData?: any;
}

interface DemoRefundResponse {
  success: boolean;
  refundId: string;
  paymentId: string;
  amount: number;
  status: string;
  error?: string;
}

@Injectable()
export class DemoPaymentProvider extends BasePaymentProvider {
  private readonly logger = new Logger(DemoPaymentProvider.name);
  private readonly successRate = 0.9; // 90% success rate for demo
  private readonly demoDatabase = new Map(); // In-memory storage for demo

  async createPayment<T = DemoPaymentResponse>(createPaymentDto: CreatePaymentDto): Promise<T> {
    this.logger.log(`Creating demo payment for transaction: ${createPaymentDto.transactionId}`);

    const { transactionId, userId, amount, currency = 'INR', description = 'Demo payment' } = createPaymentDto;

    // Generate demo payment ID and order ID
    const paymentId = `demo_pay_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const orderId = `demo_order_${transactionId}`;

    // Simulate processing delay
    await this.simulateDelay(500, 1500);

    // Simulate success/failure based on success rate
    const isSuccess = Math.random() < this.successRate;
    const status = isSuccess ? PaymentStatus.SUCCESS : PaymentStatus.FAILED;

    const paymentData = {
      paymentId,
      orderId,
      transactionId,
      userId,
      amount,
      currency,
      status,
      description,
      createdAt: new Date(),
      gateway: 'demo',
    };

    // Store in demo database
    this.demoDatabase.set(paymentId, paymentData);
    this.demoDatabase.set(orderId, paymentData);

    const response: DemoPaymentResponse = {
      success: isSuccess,
      paymentId,
      orderId,
      amount,
      currency,
      status,
      gatewayResponse: {
        gateway: 'demo',
        merchant_id: 'demo_merchant',
        transaction_id: transactionId,
        payment_method: this.getRandomPaymentMethod(),
        created_at: new Date().toISOString(),
      },
    };

    if (!isSuccess) {
      response.error = this.getRandomErrorMessage();
    }

    this.logger.log(`Demo payment ${isSuccess ? 'succeeded' : 'failed'}: ${paymentId}`);
    return response as T;
  }

  async verifyPayment<T = DemoVerificationResponse>(paymentId: string): Promise<T> {
    this.logger.log(`Verifying demo payment: ${paymentId}`);

    // Simulate verification delay
    await this.simulateDelay(200, 800);

    const paymentData = this.demoDatabase.get(paymentId);

    if (!paymentData) {
      return {
        success: false,
        paymentId,
        orderId: '',
        amount: 0,
        status: PaymentStatus.FAILED,
        verified: false,
        gatewayData: { error: 'Payment not found' },
      } as T;
    }

    // Simulate occasional verification failures
    const verificationSuccess = Math.random() < 0.95; // 95% verification success

    return {
      success: verificationSuccess,
      paymentId,
      orderId: paymentData.orderId,
      amount: paymentData.amount,
      status: paymentData.status,
      verified: verificationSuccess && paymentData.status === PaymentStatus.SUCCESS,
      gatewayData: {
        gateway: 'demo',
        verified_at: new Date().toISOString(),
        signature_valid: verificationSuccess,
        payment_method: paymentData.gatewayResponse?.payment_method,
      },
    } as T;
  }

  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T> {
    this.logger.log('Processing demo webhook');

    // Simulate webhook processing delay
    await this.simulateDelay(100, 500);

    const { payload, signature } = webhookData;

    // Simulate signature validation
    const signatureValid = this.validateWebhookSignature(signature, payload);

    if (!signatureValid) {
      return {
        success: false,
        error: 'Invalid webhook signature',
      } as T;
    }

    // Process demo webhook payload
    const event = payload.event || 'payment.success';
    const paymentId = payload.payment_id || payload.data?.payment_id;

    if (paymentId && this.demoDatabase.has(paymentId)) {
      const paymentData = this.demoDatabase.get(paymentId);

      // Update payment status based on webhook event
      if (event === 'payment.success') {
        paymentData.status = PaymentStatus.SUCCESS;
      } else if (event === 'payment.failed') {
        paymentData.status = PaymentStatus.FAILED;
      }

      this.demoDatabase.set(paymentId, paymentData);
    }

    return {
      success: true,
      event,
      paymentId,
      processed_at: new Date().toISOString(),
      webhook_id: `demo_wh_${Date.now()}`,
    } as T;
  }

  async refundPayment<T = DemoRefundResponse>(paymentId: string, amount: number): Promise<T> {
    this.logger.log(`Processing demo refund for payment: ${paymentId}, amount: ${amount}`);

    // Simulate refund processing delay
    await this.simulateDelay(800, 2000);

    const paymentData = this.demoDatabase.get(paymentId);

    if (!paymentData) {
      return {
        success: false,
        refundId: '',
        paymentId,
        amount,
        status: 'failed',
        error: 'Payment not found',
      } as T;
    }

    if (paymentData.status !== PaymentStatus.SUCCESS) {
      return {
        success: false,
        refundId: '',
        paymentId,
        amount,
        status: 'failed',
        error: 'Cannot refund unsuccessful payment',
      } as T;
    }

    if (amount > paymentData.amount) {
      return {
        success: false,
        refundId: '',
        paymentId,
        amount,
        status: 'failed',
        error: 'Refund amount exceeds payment amount',
      } as T;
    }

    // Simulate refund success/failure
    const refundSuccess = Math.random() < 0.95; // 95% refund success rate

    const refundId = `demo_rfnd_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    if (refundSuccess) {
      // Update payment status to refunded if full refund
      if (amount === paymentData.amount) {
        paymentData.status = PaymentStatus.REFUNDED;
        this.demoDatabase.set(paymentId, paymentData);
      }

      return {
        success: true,
        refundId,
        paymentId,
        amount,
        status: 'processed',
      } as T;
    } else {
      return {
        success: false,
        refundId: '',
        paymentId,
        amount,
        status: 'failed',
        error: 'Refund processing failed',
      } as T;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected validateWebhookSignature(signature: string, payload: any): boolean {
    // Demo webhook signature validation
    // In a real implementation, this would validate against actual webhook secrets
    return signature === 'demo_signature' || signature?.startsWith('demo_');
  }

  private async simulateDelay(minMs: number, maxMs: number): Promise<void> {
    const delay = Math.random() * (maxMs - minMs) + minMs;
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  private getRandomPaymentMethod(): string {
    const methods = ['upi', 'card', 'netbanking', 'wallet'];
    return methods[Math.floor(Math.random() * methods.length)];
  }

  private getRandomErrorMessage(): string {
    const errors = [
      'Insufficient funds',
      'Card declined',
      'Network timeout',
      'Invalid OTP',
      'Transaction limit exceeded',
      'Bank server error',
    ];
    return errors[Math.floor(Math.random() * errors.length)];
  }

  // Utility methods for testing
  getDemoDatabase(): Map<string, any> {
    return this.demoDatabase;
  }

  clearDemoDatabase(): void {
    this.demoDatabase.clear();
    this.logger.log('Demo database cleared');
  }

  setSuccessRate(rate: number): void {
    if (rate >= 0 && rate <= 1) {
      (this as any).successRate = rate;
      this.logger.log(`Demo success rate set to ${rate * 100}%`);
    }
  }

  // Development helpers
  getPaymentStats(): any {
    const payments = Array.from(this.demoDatabase.values());
    const stats = payments.reduce(
      (acc, payment) => {
        acc.total++;
        if (payment.status === PaymentStatus.SUCCESS) acc.successful++;
        if (payment.status === PaymentStatus.FAILED) acc.failed++;
        if (payment.status === PaymentStatus.REFUNDED) acc.refunded++;
        acc.totalAmount += payment.amount;
        return acc;
      },
      { total: 0, successful: 0, failed: 0, refunded: 0, totalAmount: 0 },
    );

    return {
      ...stats,
      successRate: stats.total > 0 ? (stats.successful / stats.total) * 100 : 0,
    };
  }
}
