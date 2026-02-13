import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { Payment } from '../database/entities/payment.entity';
import { DemoPaymentProvider } from './providers/demo.provider';
import { PaymentsService } from './services/payments.service';

describe('PaymentsService Integration', () => {
  let service: PaymentsService;

  const mockPaymentRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findAndCount: jest.fn(),
  };

  const mockCacheService = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
  };

  const mockMonitoringService = {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  };

  const mockRazorpayProvider = {
    createPayment: jest.fn(),
    verifyPayment: jest.fn(),
    processWebhook: jest.fn(),
  };

  const mockCashfreeProvider = {
    createPayment: jest.fn(),
    verifyPayment: jest.fn(),
    processWebhook: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        DemoPaymentProvider,
        {
          provide: getRepositoryToken(Payment),
          useValue: mockPaymentRepository,
        },
        {
          provide: 'CacheService',
          useValue: mockCacheService,
        },
        {
          provide: 'MonitoringService',
          useValue: mockMonitoringService,
        },
        {
          provide: 'RazorpayProvider',
          useValue: mockRazorpayProvider,
        },
        {
          provide: 'CashfreeProvider',
          useValue: mockCashfreeProvider,
        },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    it('should create payment using demo provider', async () => {
      const mockPayment = {
        id: 'test-payment-id',
        transactionId: 'test-transaction-123',
        userId: 'user-123',
        amount: 1000,
        status: PaymentStatus.PENDING,
        gateway: PaymentGateway.DEMO,
        gatewayPaymentId: 'demo_pay_123',
      };

      mockPaymentRepository.create.mockReturnValue(mockPayment);
      mockPaymentRepository.save.mockResolvedValue({
        ...mockPayment,
        status: PaymentStatus.SUCCESS,
      });

      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-transaction-123',
        userId: 'user-123',
        amount: 1000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test payment',
      };

      const result = await service.create(createPaymentDto);

      expect(result).toBeDefined();
      expect(result.transactionId).toBe(createPaymentDto.transactionId);
      expect(mockPaymentRepository.create).toHaveBeenCalled();
      expect(mockPaymentRepository.save).toHaveBeenCalled();
    });

    it('should handle payment creation errors', async () => {
      const createPaymentDto: CreatePaymentDto = {
        transactionId: 'test-transaction-fail',
        userId: 'user-123',
        amount: 1000,
        gateway: PaymentGateway.DEMO,
        currency: 'INR',
        description: 'Test failed payment',
      };

      mockPaymentRepository.create.mockImplementation(() => {
        throw new Error('Database error');
      });

      await expect(service.create(createPaymentDto)).rejects.toThrow('Database error');
    });
  });

  describe('processWebhook', () => {
    it('should process demo webhook successfully', async () => {
      const mockPayment = {
        id: 'test-payment-id',
        transactionId: 'test-transaction-123',
        status: PaymentStatus.PENDING,
        gateway: PaymentGateway.DEMO,
      };

      mockPaymentRepository.findOne.mockResolvedValue(mockPayment);
      mockPaymentRepository.save.mockResolvedValue({
        ...mockPayment,
        status: PaymentStatus.SUCCESS,
      });

      const webhookData = {
        payment_id: 'demo_pay_123',
        status: 'success',
      };

      const result = await service.processWebhook(PaymentGateway.DEMO, webhookData);

      expect(result).toBeDefined();
      expect(mockPaymentRepository.findOne).toHaveBeenCalled();
    });
  });

  describe('Demo Provider Statistics', () => {
    it('should get demo statistics', async () => {
      const stats = await service.getDemoStats();

      expect(stats).toBeDefined();
      expect(stats.total).toBeDefined();
      expect(stats.successful).toBeDefined();
      expect(stats.failed).toBeDefined();
      expect(stats.successRate).toBeDefined();
    });

    it('should update demo success rate', async () => {
      const newRate = 0.5;
      const result = await service.setDemoSuccessRate(newRate);

      expect(result.message).toContain('Success rate updated');
    });

    it('should clear demo database', async () => {
      const result = await service.clearDemoDatabase();

      expect(result.message).toContain('Demo database cleared');
    });
  });
});
