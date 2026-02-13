import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { PlansService } from '../plans/plans.service';
import { TransactionsService } from '../transactions/transactions.service';
import { User } from '../database/entities/user.entity';
import { WalletService } from '../wallet/wallet.service';
import { CheckStatusDto, RechargeRequestDto, ValidateNumberDto } from './dto/recharge-request.dto';
import {
  NumberValidationResponseDto,
  RechargeResponseDto,
  RechargeStatusResponseDto,
} from './dto/recharge-response.dto';
import { IRechargeProvider, RechargeStatus } from './interfaces/recharge-provider.interface';
import { DemoRechargeProvider } from './providers/demo-recharge.provider';

@Injectable()
export class RechargeService {
  private readonly logger = new Logger(RechargeService.name);
  private readonly providers = new Map<string, IRechargeProvider>();

  constructor(
    private readonly walletService: WalletService,
    private readonly transactionsService: TransactionsService,
    private readonly plansService: PlansService,
  ) {
    // Initialize providers
    this.initializeProviders();
  }

  private initializeProviders() {
    // Initialize demo provider
    const demoProvider = new DemoRechargeProvider();
    this.providers.set(demoProvider.getName(), demoProvider);

    this.logger.log(`Initialized ${this.providers.size} recharge providers`);
  }

  async validateMobileNumber(dto: ValidateNumberDto): Promise<NumberValidationResponseDto> {
    this.logger.log(`Validating mobile number: ${dto.mobileNumber}`);

    // Use the first available provider for validation (demo provider)
    const provider = this.getDefaultProvider();

    const result = await provider.validateNumber({
      mobileNumber: dto.mobileNumber,
      operatorId: dto.operatorId,
    });

    return result;
  }

  async processRecharge(dto: RechargeRequestDto, user: User): Promise<RechargeResponseDto> {
    this.logger.log(`Processing recharge for user: ${user.id}`);

    // Generate transaction ID
    const transactionId = this.generateTransactionId();

    try {
      // 1. Validate plan if provided
      let plan = null;
      if (dto.planId) {
        plan = await this.plansService.findOne(dto.planId);
        if (!plan) {
          throw new BadRequestException('Invalid plan selected');
        }
        // Ensure amount matches plan amount
        if (dto.amount !== plan.amount) {
          throw new BadRequestException('Amount does not match selected plan');
        }
      }

      // 2. Check wallet balance
      const wallet = await this.walletService.getWallet(user.id);
      if (!wallet || wallet.balance < dto.amount) {
        throw new BadRequestException('Insufficient wallet balance');
      }

      // 3. Validate mobile number
      const validation = await this.validateMobileNumber({
        mobileNumber: dto.mobileNumber,
        operatorId: dto.operatorId,
      });

      if (!validation.valid) {
        throw new BadRequestException(validation.message || 'Invalid mobile number');
      }

      // 4. Create pending transaction record
      const transaction = await this.transactionsService.createTransaction(
        user.id,
        wallet.id,
        dto.amount,
        TransactionType.DEBIT,
        `Recharge for ${dto.mobileNumber}`,
        TransactionStatus.PENDING,
        transactionId,
        'RECHARGE',
        {
          rechargeType: 'mobile',
          mobileNumber: dto.mobileNumber,
          operatorId: dto.operatorId,
          circleId: dto.circleId,
          planId: dto.planId,
        },
        'RECHARGE',
      );

      // 5. Process recharge with provider
      const provider = this.getDefaultProvider();
      const rechargeResult = await provider.processRecharge({
        mobileNumber: dto.mobileNumber,
        operatorId: dto.operatorId,
        circleId: dto.circleId,
        amount: dto.amount,
        planId: dto.planId,
        userId: user.id,
        transactionId,
      });

      // 6. Update transaction and wallet based on result
      if (rechargeResult.success && rechargeResult.status === RechargeStatus.SUCCESS) {
        // Deduct from wallet
        await this.walletService.updateBalance(
          user.id,
          -dto.amount,
          TransactionType.DEBIT,
          `Recharge for ${dto.mobileNumber}`,
          transactionId,
        );

        // Update transaction status
        await this.transactionsService.updateTransactionStatus(transaction.id, TransactionStatus.COMPLETED, {
          providerReferenceId: rechargeResult.providerReferenceId,
          operatorTransactionId: rechargeResult.operatorTransactionId,
        });

        this.logger.log(`Recharge successful for transaction: ${transactionId}`);
      } else {
        // Mark transaction as failed
        await this.transactionsService.updateTransactionStatus(transaction.id, TransactionStatus.FAILED, {
          failureReason: rechargeResult.message,
        });

        this.logger.warn(`Recharge failed for transaction: ${transactionId} - ${rechargeResult.message}`);
      }

      // 7. Return response
      return {
        success: rechargeResult.success,
        transactionId,
        providerReferenceId: rechargeResult.providerReferenceId,
        status: rechargeResult.status,
        message: rechargeResult.message,
        operatorTransactionId: rechargeResult.operatorTransactionId,
        balance: rechargeResult.balance,
        timestamp: rechargeResult.timestamp,
        amount: dto.amount,
        mobileNumber: dto.mobileNumber,
        operatorName: validation.operatorName,
      };
    } catch (error) {
      this.logger.error(`Recharge processing failed for transaction: ${transactionId}`, error.stack);

      // Update transaction as failed if it exists
      try {
        const existingTransaction = await this.transactionsService.getTransactionByReference(transactionId);
        if (existingTransaction) {
          await this.transactionsService.updateTransactionStatus(existingTransaction.id, TransactionStatus.FAILED, {
            failureReason: error.message,
          });
        }
      } catch (updateError) {
        this.logger.error('Failed to update transaction status on error', updateError);
      }

      throw error;
    }
  }

  async checkRechargeStatus(dto: CheckStatusDto): Promise<RechargeStatusResponseDto> {
    this.logger.log(`Checking status for transaction: ${dto.transactionId}`);

    // Get transaction from database
    const transaction = await this.transactionsService.getTransactionByReference(dto.transactionId);
    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    // Extract metadata
    const metadata = transaction.metadata || {};
    const providerReferenceId = metadata.providerReferenceId;

    // If transaction is still processing and has provider reference, check with provider
    if (transaction.status === TransactionStatus.PENDING && providerReferenceId) {
      const provider = this.getDefaultProvider();

      try {
        const providerStatus = await provider.checkStatus({
          providerReferenceId,
          transactionId: dto.transactionId,
        });

        // Update transaction if status changed
        const newStatus = this.mapRechargeStatusToTransactionStatus(providerStatus.status);
        if (newStatus !== transaction.status) {
          await this.transactionsService.updateTransactionStatus(transaction.id, newStatus, {
            operatorTransactionId: providerStatus.operatorTransactionId,
          });

          // If recharge succeeded after being pending, deduct from wallet
          if (providerStatus.status === RechargeStatus.SUCCESS && transaction.status === TransactionStatus.PENDING) {
            await this.walletService.updateBalance(
              transaction.userId,
              -transaction.amount,
              TransactionType.DEBIT,
              `Recharge for ${metadata.mobileNumber}`,
              dto.transactionId,
            );
          }
        }

        return {
          transactionId: dto.transactionId,
          status: providerStatus.status,
          providerReferenceId,
          operatorTransactionId: providerStatus.operatorTransactionId,
          message: providerStatus.message,
          timestamp: providerStatus.timestamp,
          amount: transaction.amount,
          mobileNumber: metadata.mobileNumber,
        };
      } catch (error) {
        this.logger.warn(`Provider status check failed for transaction: ${dto.transactionId}`, error.message);
      }
    }

    // Return transaction status from database
    const rechargeStatus = this.mapTransactionStatusToRechargeStatus(transaction.status);
    return {
      transactionId: dto.transactionId,
      status: rechargeStatus,
      providerReferenceId: metadata.providerReferenceId,
      operatorTransactionId: metadata.operatorTransactionId,
      message: this.getStatusMessage(rechargeStatus),
      timestamp: transaction.updatedAt,
      amount: transaction.amount,
      mobileNumber: metadata.mobileNumber,
    };
  }

  async getSupportedOperators(): Promise<any[]> {
    // This would typically come from database or external API
    // For demo, return static list
    return [
      { id: 'JIO', name: 'Reliance Jio', type: 'prepaid' },
      { id: 'AIRTEL', name: 'Bharti Airtel', type: 'prepaid' },
      { id: 'VODAFONE', name: 'Vodafone Idea', type: 'prepaid' },
      { id: 'BSNL', name: 'BSNL', type: 'prepaid' },
      { id: 'IDEA', name: 'Vodafone Idea', type: 'prepaid' },
    ];
  }

  private getDefaultProvider(): IRechargeProvider {
    const provider = this.providers.get('DemoRecharge');
    if (!provider) {
      throw new Error('No recharge provider available');
    }
    return provider;
  }

  private generateTransactionId(): string {
    return `RCH_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  }

  private getStatusMessage(status: RechargeStatus): string {
    switch (status) {
      case RechargeStatus.SUCCESS:
        return 'Recharge completed successfully';
      case RechargeStatus.FAILED:
        return 'Recharge failed';
      case RechargeStatus.PENDING:
        return 'Recharge is being processed';
      case RechargeStatus.PROCESSING:
        return 'Recharge is in progress';
      default:
        return 'Unknown status';
    }
  }

  private mapRechargeStatusToTransactionStatus(rechargeStatus: RechargeStatus): TransactionStatus {
    switch (rechargeStatus) {
      case RechargeStatus.SUCCESS:
        return TransactionStatus.COMPLETED;
      case RechargeStatus.FAILED:
        return TransactionStatus.FAILED;
      case RechargeStatus.PENDING:
      case RechargeStatus.PROCESSING:
        return TransactionStatus.PENDING;
      default:
        return TransactionStatus.PENDING;
    }
  }

  private mapTransactionStatusToRechargeStatus(txnStatus: TransactionStatus): RechargeStatus {
    switch (txnStatus) {
      case TransactionStatus.COMPLETED:
        return RechargeStatus.SUCCESS;
      case TransactionStatus.FAILED:
        return RechargeStatus.FAILED;
      case TransactionStatus.PENDING:
        return RechargeStatus.PENDING;
      case TransactionStatus.CANCELLED:
        return RechargeStatus.FAILED;
      default:
        return RechargeStatus.PENDING;
    }
  }
}
