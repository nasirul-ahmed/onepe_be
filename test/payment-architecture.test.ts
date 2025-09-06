import { Test, TestingModule } from '@nestjs/testing';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { PaymentProviderFactory } from '../src/modules/payments/factories/payment-provider.factory';
import { GatewayResponseHandler } from '../src/modules/payments/handlers/gateway-response.handler';
import { DemoPaymentProvider } from '../src/modules/payments/providers/demo.provider';
import { PaymentOperationsStrategy } from '../src/modules/payments/strategies/payment-operations.strategy';

describe('Payment Architecture Integration', () => {
  let factory: PaymentProviderFactory;
  let strategy: PaymentOperationsStrategy;
  let handler: GatewayResponseHandler;
  let demoProvider: DemoPaymentProvider;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentProviderFactory,
        PaymentOperationsStrategy,
        GatewayResponseHandler,
        DemoPaymentProvider,
        {
          provide: 'RazorpayProvider',
          useValue: {},
        },
        {
          provide: 'CashfreeProvider',
          useValue: {},
        },
      ],
    }).compile();

    factory = module.get<PaymentProviderFactory>(PaymentProviderFactory);
    strategy = module.get<PaymentOperationsStrategy>(PaymentOperationsStrategy);
    handler = module.get<GatewayResponseHandler>(GatewayResponseHandler);
    demoProvider = module.get<DemoPaymentProvider>(DemoPaymentProvider);
  });

  describe('Factory Pattern', () => {
    it('should be able to get demo provider', () => {
      const provider = factory.getProvider(PaymentGateway.DEMO);
      expect(provider).toBeDefined();
      expect(provider).toBeInstanceOf(DemoPaymentProvider);
    });

    it('should check provider availability', () => {
      expect(factory.isProviderAvailable(PaymentGateway.DEMO)).toBe(true);
    });

    it('should list available providers', () => {
      const providers = factory.getAvailableProviders();
      expect(providers).toContain(PaymentGateway.DEMO);
    });
  });

  describe('Strategy Pattern', () => {
    it('should be able to create payment through strategy', async () => {
      const createPaymentDto = {
        transactionId: 'test-123',
        userId: 'user-456',
        amount: 100,
        currency: 'INR',
        gateway: PaymentGateway.DEMO,
      };

      const result = await strategy.createPayment(createPaymentDto);
      expect(result).toBeDefined();
      expect(result.gatewayPaymentId).toBeDefined();
      expect(result.status).toBeDefined();
    });
  });

  describe('Handler Pattern', () => {
    it('should extract payment info from gateway response', () => {
      const demoResponse = {
        success: true,
        paymentId: 'demo_pay_123',
        orderId: 'demo_order_456',
        amount: 100,
        status: 'SUCCESS',
      };

      const result = handler.extractPaymentInfo(PaymentGateway.DEMO, demoResponse);
      expect(result).toBeDefined();
      expect(result.gatewayPaymentId).toBe('demo_pay_123');
    });
  });

  describe('Generic Interface Implementation', () => {
    it('should work with generic types', async () => {
      const createPaymentDto = {
        transactionId: 'test-123',
        userId: 'user-456',
        amount: 100,
        currency: 'INR',
        gateway: PaymentGateway.DEMO,
      };

      // Test that createPayment returns the expected type
      const result = await demoProvider.createPayment(createPaymentDto);
      expect(result).toBeDefined();
      expect(result.paymentId).toBeDefined();
      expect(result.success).toBeDefined();
    });

    it('should verify payment with generic type', async () => {
      const result = await demoProvider.verifyPayment('demo_pay_123');
      expect(result).toBeDefined();
      expect(result.verified).toBeDefined();
    });
  });
});
