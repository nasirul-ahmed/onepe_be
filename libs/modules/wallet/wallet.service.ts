import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { LockType } from '@shared/constants/lock-types';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { Currency, WalletStatus } from '@shared/enums/wallet.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { DataSource, Repository } from 'typeorm';
import { CacheService } from '../cache/cache.service';
import { Transaction } from '../database/entities/transaction.entity';
import { User } from '../database/entities/user.entity';
import { LedgerEntryType } from '../database/entities/wallet-ledger.entity';
import { Wallet } from '../database/entities/wallet.entity';
import { MonitoringService } from '../monitoring';
import { TransactionsService } from '../transactions/transactions.service';
import { WalletLedgerService } from './wallet-ledger.service';

export interface ReserveBalanceResult {
  wallet: Wallet;
  transaction: Transaction;
  holdId: string;
}

export interface WalletBalanceResponse {
  walletId: string;
  totalBalance: number;
  heldBalance: number;
  availableBalance: number;
}

@Injectable()
export class WalletService {
  constructor(
    private monitor: MonitoringService,
    private dataSource: DataSource,
    private cacheService: CacheService,
    private ledgerService: WalletLedgerService,
    @InjectRepository(Wallet) private readonly walletRepository: Repository<Wallet>,
    @Inject(forwardRef(() => TransactionsService)) private txnService: TransactionsService,
    @InjectRepository(Transaction) private readonly transactionRepository: Repository<Transaction>,
  ) {}

  async createWallet(userId: string): Promise<Wallet> {
    const wallet = this.walletRepository.create({
      user: { id: userId } as User,
      balance: 0,
      status: WalletStatus.ACTIVE,
      currency: Currency.INR,
    });

    return this.walletRepository.save(wallet);
  }

  async getWallet(userId: string): Promise<Wallet> {
    // Try cache service first
    const cacheKey = `wallet:${userId}`;
    const cached = await this.cacheService.getCache<Wallet>(cacheKey);
    if (cached) {
      return cached;
    }
    const wallet = await this.walletRepository.findOne({
      where: { user: { id: userId } },
      relations: ['user'],
    });
    if (!wallet) {
      throw new NotFoundClientError({
        message: 'Wallet not found',
        code: ErrorCodes.WALLET_NOT_FOUND,
        context: {},
      });
    }
    // Cache wallet for 60 seconds
    await this.cacheService.setCache({ key: cacheKey, data: wallet, expire: 60 });
    return wallet;
  }

  async updateBalance(
    userId: string,
    amount: number,
    type: TransactionType,
    description: string,
    reference?: string,
    provider?: string,
    metadata?: any,
  ): Promise<{ wallet: Wallet; transaction: Transaction }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const wallet = await queryRunner.manager.findOne(Wallet, {
        where: { user: { id: userId } },
        lock: { mode: 'pessimistic_write' },
      });

      if (!wallet) {
        throw new NotFoundClientError({
          message: 'Wallet not found',
          code: ErrorCodes.WALLET_NOT_FOUND,
          context: {},
        });
      }
      if (wallet.status !== WalletStatus.ACTIVE) {
        throw new NotValidClientError({
          message: 'Wallet is not active',
          code: ErrorCodes.WALLET_NOT_ACTIVE,
          context: {},
        });
      }
      // Validate transaction based on type
      if (type === TransactionType.DEBIT && wallet.balance < amount) {
        throw new NotValidClientError({
          message: 'Insufficient balance',
          code: ErrorCodes.INSUFFICIENT_BALANCE,
          context: {},
        });
      }

      // Update balance
      if (type === TransactionType.CREDIT) {
        wallet.balance += amount;
      } else if (type === TransactionType.DEBIT) {
        wallet.balance -= amount;
      }

      wallet.version += 1;

      // Create transaction record using TransactionsService
      const transaction = await this.txnService.createTransaction(
        userId,
        wallet.id,
        amount,
        type,
        description,
        TransactionStatus.COMPLETED,
        reference,
        provider,
        metadata,
        type === TransactionType.CREDIT ? 'recharge' : 'transfer',
      );

      await queryRunner.manager.save(wallet);
      await queryRunner.commitTransaction();

      return { wallet, transaction };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async getTransactions(userId: string, page = 1, limit = 10): Promise<PaginatedResponseDto<Transaction>> {
    const [transactions, total] = await this.transactionRepository.findAndCount({
      where: { user: { id: userId } },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data: transactions,
      meta: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasPrevious: page > 1,
        hasNext: page < Math.ceil(total / limit),
      },
    };
  }

  /**
   * Get wallet balance breakdown (total, held, available)
   */
  async getWalletBalance(userId: string): Promise<WalletBalanceResponse> {
    const wallet = await this.getWallet(userId);
    const totalBalance = Number(wallet.balance);
    const heldBalance = Number(wallet.heldBalance);
    const availableBalance = totalBalance - heldBalance;

    return {
      walletId: wallet.id,
      totalBalance,
      heldBalance,
      availableBalance,
    };
  }

  /**
   * Reserve balance for a pending transaction (e.g., recharge in progress)
   * Moves amount from available to held balance
   *
   * Flow: available 500 → 400, held 0 → 100
   * Ledger: writes RESERVE entry
   */
  async reserveBalance(
    userId: string,
    amount: number,
    transactionId: string,
    description?: string,
    idempotencyKey?: string,
    metadata?: Record<string, any>,
  ): Promise<ReserveBalanceResult> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Get wallet with pessimistic lock
      const wallet = await queryRunner.manager.findOne(Wallet, {
        where: { user: { id: userId } },
        lock: { mode: LockType.PESSIMISTIC_WRITE },
      });

      if (!wallet) {
        throw new NotFoundClientError({
          message: 'Wallet not found',
          code: ErrorCodes.WALLET_NOT_FOUND,
          context: {},
        });
      }

      if (wallet.status !== WalletStatus.ACTIVE) {
        throw new NotValidClientError({
          message: 'Wallet is not active',
          code: ErrorCodes.WALLET_NOT_ACTIVE,
          context: {},
        });
      }

      // Check available balance (total - held)
      const availableBalance = Number(wallet.balance) - Number(wallet.heldBalance);
      if (availableBalance < amount) {
        throw new NotValidClientError({
          message: `Insufficient available balance. Required: ${amount}, Available: ${availableBalance}`,
          code: ErrorCodes.INSUFFICIENT_BALANCE,
          context: { availableBalance, requiredAmount: amount },
        });
      }

      // Reserve the amount (move from available to held)
      wallet.heldBalance = Number(wallet.heldBalance) + amount;
      wallet.version += 1;

      // Create transaction record with HOLD status
      const transaction = this.transactionRepository.create({
        user: { id: userId } as User,
        wallet: wallet,
        amount,
        type: TransactionType.DEBIT,
        status: TransactionStatus.PROCESSING,
        description: description || `Balance reserved for transaction`,
        reference: transactionId,
        provider: 'RECHARGE',
        walletHold: true,
        idempotencyKey,
        metadata: {
          holdType: 'reserve',
          reservedAt: new Date().toISOString(),
          ...metadata,
        },
      });

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);
      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      await this.ledgerService.writeLedger(
        wallet.id,
        amount,
        LedgerEntryType.RESERVE,
        transactionId,
        Number(wallet.balance), // Balance doesn't change on reserve, only held increases
        idempotencyKey,
        {
          service: 'recharge',
          ...metadata,
        },
        description,
      );

      this.monitor.log('info', 'Wallet balance reserved', {
        userId,
        transactionId,
        amount,
        availableBalance,
        newAvailableBalance: availableBalance - amount,
      });

      // Invalidate cache
      await this.cacheService.delCache(`wallet:${userId}`);

      return {
        wallet,
        transaction,
        holdId: transaction.id,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Confirm hold as actual debit (on successful recharge)
   * Deducts the held amount from total balance and clears hold
   *
   * Flow: total 500 → 400, held 100 → 0
   * Ledger: writes CONFIRM entry
   */
  async confirmHold(
    transactionId: string,
    providerReferenceId?: string,
  ): Promise<{ wallet: Wallet; transaction: Transaction }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Find the transaction
      const transaction = await queryRunner.manager.findOne(Transaction, {
        where: { reference: transactionId },
        relations: ['wallet'],
      });

      if (!transaction) {
        throw new NotFoundClientError({
          message: 'Transaction not found',
          code: ErrorCodes.TRANSACTION_NOT_FOUND,
          context: {},
        });
      }

      if (!transaction.walletHold) {
        throw new NotValidClientError({
          message: 'Transaction does not have a wallet hold',
          code: ErrorCodes.INVALID_REQUEST,
          context: {},
        });
      }

      const wallet = transaction.wallet;
      const holdAmount = Number(transaction.amount);

      // Verify hold amount matches wallet held balance
      if (Number(wallet.heldBalance) < holdAmount) {
        throw new NotValidClientError({
          message: 'Hold amount mismatch',
          code: ErrorCodes.INVALID_REQUEST,
          context: { expectedHold: holdAmount, actualHeldBalance: wallet.heldBalance },
        });
      }

      // Deduct from total balance and release hold
      wallet.balance = Number(wallet.balance) - holdAmount;
      wallet.heldBalance = Number(wallet.heldBalance) - holdAmount;
      wallet.version += 1;

      // Update transaction status
      transaction.status = TransactionStatus.COMPLETED;
      transaction.completedAt = new Date();
      if (providerReferenceId) {
        transaction.metadata = {
          ...transaction.metadata,
          providerReferenceId,
        };
      }

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);
      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      await this.ledgerService.writeLedger(
        wallet.id,
        holdAmount,
        LedgerEntryType.CONFIRM,
        transactionId,
        Number(wallet.balance),
        transaction.idempotencyKey,
        {
          service: 'recharge',
          providerReferenceId,
        },
      );

      // Invalidate cache
      await this.cacheService.delCache(`wallet:${transaction.userId}`);

      this.monitor.log('info', 'Wallet hold confirmed', {
        userId: transaction.userId,
        transactionId,
        amount: holdAmount,
        providerReferenceId,
      });

      return { wallet, transaction };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Release hold back to available balance (on failed recharge)
   * Returns held amount back to available balance
   *
   * Flow: total 500 → 500, held 100 → 0 (available: 400 → 500)
   * Ledger: writes RELEASE entry
   */
  async releaseHold(
    transactionId: string,
    failureReason?: string,
  ): Promise<{ wallet: Wallet; transaction: Transaction }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Find the transaction
      const transaction = await queryRunner.manager.findOne(Transaction, {
        where: { reference: transactionId },
        relations: ['wallet'],
      });

      if (!transaction) {
        throw new NotFoundClientError({
          message: 'Transaction not found',
          code: ErrorCodes.TRANSACTION_NOT_FOUND,
          context: {},
        });
      }

      if (!transaction.walletHold) {
        throw new NotValidClientError({
          message: 'Transaction does not have a wallet hold',
          code: ErrorCodes.INVALID_REQUEST,
          context: {},
        });
      }

      const wallet = transaction.wallet;
      const holdAmount = Number(transaction.amount);

      // Verify hold amount matches wallet held balance
      if (Number(wallet.heldBalance) < holdAmount) {
        throw new NotValidClientError({
          message: 'Hold amount mismatch',
          code: ErrorCodes.INVALID_REQUEST,
          context: { expectedHold: holdAmount, actualHeldBalance: wallet.heldBalance },
        });
      }

      // Release hold (return to available, total unchanged)
      wallet.heldBalance = Number(wallet.heldBalance) - holdAmount;
      wallet.version += 1;

      // Update transaction status
      transaction.status = TransactionStatus.FAILED;
      transaction.metadata = {
        ...transaction.metadata,
        failureReason: failureReason || 'Hold released',
        releasedAt: new Date().toISOString(),
      };

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);
      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      await this.ledgerService.writeLedger(
        wallet.id,
        holdAmount,
        LedgerEntryType.RELEASE,
        transactionId,
        Number(wallet.balance),
        transaction.idempotencyKey,
        {
          service: 'recharge',
          failureReason: failureReason || 'Hold released',
        },
      );

      // Invalidate cache
      await this.cacheService.delCache(`wallet:${transaction.userId}`);

      this.monitor.log('info', 'Wallet hold released', {
        userId: transaction.userId,
        transactionId,
        amount: holdAmount,
        failureReason,
      });

      return { wallet, transaction };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Credit wallet (for refunds or deposits)
   * Adds amount to wallet balance
   * Ledger: writes CREDIT entry
   */
  async creditWallet(input: {
    userId: string;
    amount: number;
    description: string;
    reference?: string;
    metadata?: any;
    idempotencyKey?: string;
  }): Promise<{ wallet: Wallet; transaction: Transaction }> {
    const { userId, amount, description, reference, metadata, idempotencyKey } = input;
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const wallet = await queryRunner.manager.findOne(Wallet, {
        where: { user: { id: userId } },
        lock: { mode: 'pessimistic_write' },
      });

      if (!wallet) {
        throw new NotFoundClientError({
          message: 'Wallet not found',
          code: ErrorCodes.WALLET_NOT_FOUND,
          context: {},
        });
      }

      if (wallet.status !== WalletStatus.ACTIVE) {
        throw new NotValidClientError({
          message: 'Wallet is not active',
          code: ErrorCodes.WALLET_NOT_ACTIVE,
          context: {},
        });
      }

      // Credit wallet
      wallet.balance = Number(wallet.balance) + amount;
      wallet.version += 1;

      // Create transaction record
      const transaction = this.transactionRepository.create({
        user: { id: userId } as User,
        wallet: wallet,
        amount,
        type: TransactionType.CREDIT,
        status: TransactionStatus.COMPLETED,
        description,
        reference,
        provider: metadata?.provider || 'REFUND',
        metadata,
        idempotencyKey,
        completedAt: new Date(),
      });

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);
      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      await this.ledgerService.writeLedger(
        wallet.id,
        amount,
        LedgerEntryType.CREDIT,
        reference || transaction.id,
        Number(wallet.balance),
        idempotencyKey,
        {
          service: metadata?.service || 'refund',
          reason: metadata?.reason,
          ...metadata,
        },
        description,
      );

      // Invalidate cache
      await this.cacheService.delCache(`wallet:${userId}`);

      this.monitor.log('info', 'Wallet credited', {
        userId,
        transactionId: transaction.id,
        amount,
        description,
        reference,
      });

      return { wallet, transaction };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
