import { Test, TestingModule } from '@nestjs/testing';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { DemoPaymentProvider } from './demo.provider';

describe('DemoPaymentProvider', () => {
  let provider: DemoPaymentProvider;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [DemoPaymentProvider],
    }).compile();

    provider = module.get<DemoPaymentProvider>(DemoPaymentProvider);
  });

  describe('createPayment', () => {
    it('should create a payment successfully', async () => {
      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-transaction-123',
        userId: 'user-123',
        amount: 1000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test payment',
      };

      const result = await provider.createPayment(createPaymentDto);

      expect(result).toBeDefined();
      expect(result.paymentId).toMatch(/^demo_pay_/);
      expect(result.orderId).toBe(`demo_order_${createPaymentDto.transactionId}`);
      expect(result.amount).toBe(createPaymentDto.amount);
      expect(result.currency).toBe(createPaymentDto.currency);
      expect([PaymentStatus.SUCCESS, PaymentStatus.FAILED]).toContain(result.status);
      expect(result.gatewayResponse).toBeDefined();
      expect(result.gatewayResponse.gateway).toBe('demo');
    });

    it('should handle payment failures', async () => {
      // Mock Math.random to force failure
      jest.spyOn(Math, 'random').mockReturnValue(0.95); // Greater than success rate

      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-transaction-fail',
        userId: 'user-123',
        amount: 500,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test failed payment',
      };

      const result = await provider.createPayment(createPaymentDto);

      expect(result.success).toBe(false);
      expect(result.status).toBe(PaymentStatus.FAILED);
      expect(result.error).toBeDefined();

      jest.restoreAllMocks();
    });

    it('should store payment data for later verification', async () => {
      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-transaction-store',
        userId: 'user-123',
        amount: 750,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test storage',
      };

      const result = await provider.createPayment(createPaymentDto);
      const verification = await provider.verifyPayment(result.paymentId);

      expect(verification.paymentId).toBe(result.paymentId);
      expect(verification.orderId).toBe(result.orderId);
      expect(verification.amount).toBe(result.amount);
    });
  });

  describe('verifyPayment', () => {
    it('should verify existing payment', async () => {
      // First create a payment
      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-verify-123',
        userId: 'user-123',
        amount: 1200,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test verification',
      };

      const payment = await provider.createPayment(createPaymentDto);
      const verification = await provider.verifyPayment(payment.paymentId);

      expect(verification).toBeDefined();
      expect(verification.paymentId).toBe(payment.paymentId);
      expect(verification.orderId).toBe(payment.orderId);
      expect(verification.amount).toBe(payment.amount);
      expect(verification.gatewayData).toBeDefined();
      expect(verification.gatewayData.gateway).toBe('demo');
    });

    it('should return failure for non-existent payment', async () => {
      const verification = await provider.verifyPayment('non-existent-payment-id');

      expect(verification.success).toBe(false);
      expect(verification.verified).toBe(false);
      expect(verification.status).toBe(PaymentStatus.FAILED);
      expect(verification.gatewayData.error).toBe('Payment not found');
    });

    it('should handle verification failures', async () => {
      // Mock Math.random to force verification failure
      jest.spyOn(Math, 'random').mockReturnValue(0.97); // Greater than 0.95 verification rate

      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-verify-fail',
        userId: 'user-123',
        amount: 800,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test verification failure',
      };

      const payment = await provider.createPayment(createPaymentDto);
      const verification = await provider.verifyPayment(payment.paymentId);

      expect(verification.success).toBe(false);
      expect(verification.verified).toBe(false);

      jest.restoreAllMocks();
    });
  });

  describe('processWebhook', () => {
    it('should process webhook with valid signature', async () => {
      const webhookData: ProcessWebhookDto = {
        payload: { test: 'data', payment_id: 'demo_pay_123' },
        signature: 'demo_signature',
        rawBody: JSON.stringify({ test: 'data', payment_id: 'demo_pay_123' }),
      };

      const result = await provider.processWebhook(webhookData);

      expect(result).toBeDefined();
      expect(result.success).toBe(true);
      expect(result.message).toBe('Webhook processed successfully');
      expect(result.data.signature_valid).toBe(true);
    });

    it('should reject webhook with invalid signature', async () => {
      const webhookData: ProcessWebhookDto = {
        payload: { test: 'data', payment_id: 'demo_pay_123' },
        signature: 'invalid_signature',
        rawBody: JSON.stringify({ test: 'data', payment_id: 'demo_pay_123' }),
      };

      const result = await provider.processWebhook(webhookData);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid webhook signature');
    });
  });

  describe('refundPayment', () => {
    it('should process refund successfully', async () => {
      // First create a successful payment
      jest.spyOn(Math, 'random').mockReturnValue(0.5); // Ensure success

      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-refund-123',
        userId: 'user-123',
        amount: 1500,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test refund payment',
      };

      const payment = await provider.createPayment(createPaymentDto);

      // Process refund
      const refund = await provider.refundPayment(payment.paymentId, 1500);

      expect(refund.success).toBe(true);
      expect(refund.paymentId).toBe(payment.paymentId);
      expect(refund.amount).toBe(1500);
      expect(refund.refundId).toMatch(/^demo_rfnd_/);

      jest.restoreAllMocks();
    });

    it('should handle partial refunds', async () => {
      jest.spyOn(Math, 'random').mockReturnValue(0.5);

      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-partial-refund',
        userId: 'user-123',
        amount: 2000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test partial refund',
      };

      const payment = await provider.createPayment(createPaymentDto);
      const refund = await provider.refundPayment(payment.paymentId, 1000);

      expect(refund.success).toBe(true);
      expect(refund.amount).toBe(1000);

      jest.restoreAllMocks();
    });

    it('should reject refund for non-existent payment', async () => {
      const refund = await provider.refundPayment('non-existent-payment', 100);

      expect(refund.success).toBe(false);
      expect(refund.error).toBe('Payment not found');
    });
  });

  describe('Demo Statistics and Configuration', () => {
    it('should update success rate', () => {
      const newRate = 0.8;
      provider.setSuccessRate(newRate);

      // Access private property for testing
      expect((provider as any).successRate).toBe(newRate);
    });

    it('should get demo statistics', () => {
      const stats = provider.getPaymentStats();

      expect(stats).toBeDefined();
      expect(stats.total).toBeDefined();
      expect(stats.successful).toBeDefined();
      expect(stats.failed).toBeDefined();
      expect(stats.successRate).toBeDefined();
      expect(stats.totalAmount).toBeDefined();
    });

    it('should clear demo database', () => {
      provider.clearDemoDatabase();
      const stats = provider.getPaymentStats();

      expect(stats.total).toBe(0);
      expect(stats.successful).toBe(0);
      expect(stats.failed).toBe(0);
    });
  });
});
