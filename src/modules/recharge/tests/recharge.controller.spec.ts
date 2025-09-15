import { Test, TestingModule } from '@nestjs/testing';
import { PlansService } from '../../plans/plans.service';
import { TransactionsService } from '../../transactions/transactions.service';
import { WalletService } from '../../wallet/wallet.service';
import { RechargeController } from '../recharge.controller';
import { RechargeService } from '../recharge.service';

describe('RechargeController', () => {
  let controller: RechargeController;
  let service: RechargeService;

  const mockWalletService = {
    getWallet: jest.fn(),
    updateBalance: jest.fn(),
  };

  const mockTransactionsService = {
    createTransaction: jest.fn(),
    updateTransactionStatus: jest.fn(),
    getTransactionByReference: jest.fn(),
  };

  const mockPlansService = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RechargeController],
      providers: [
        RechargeService,
        { provide: WalletService, useValue: mockWalletService },
        { provide: TransactionsService, useValue: mockTransactionsService },
        { provide: PlansService, useValue: mockPlansService },
      ],
    }).compile();

    controller = module.get<RechargeController>(RechargeController);
    service = module.get<RechargeService>(RechargeService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
    expect(service).toBeDefined();
  });

  describe('getSupportedOperators', () => {
    it('should return supported operators', async () => {
      const result = await controller.getSupportedOperators();

      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBeGreaterThan(0);

      // Check structure of first operator
      const firstOperator = result[0];
      expect(firstOperator).toHaveProperty('id');
      expect(firstOperator).toHaveProperty('name');
      expect(firstOperator).toHaveProperty('type');
    });
  });

  describe('validateMobileNumber', () => {
    it('should validate mobile number successfully', async () => {
      const dto = {
        mobileNumber: '9876543210',
        operatorId: 'JIO',
      };

      const result = await controller.validateMobileNumber(dto);

      expect(result).toBeDefined();
      expect(result).toHaveProperty('valid');
      expect(result).toHaveProperty('operatorName');
      expect(result).toHaveProperty('circle');
      expect(result).toHaveProperty('message');
    });

    it('should handle invalid mobile number', async () => {
      const dto = {
        mobileNumber: '123',
        operatorId: 'JIO',
      };

      const result = await controller.validateMobileNumber(dto);

      expect(result).toBeDefined();
      expect(result.valid).toBe(false);
      expect(result.message).toContain('Invalid');
    });
  });
});
