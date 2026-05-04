import { DatabaseService, Paginated, SortDir } from '@modules/database/database.service';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { LockType } from '@shared/constants/lock-types';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { Currency, WalletStatus } from '@shared/enums/wallet.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { CacheService } from '../cache/cache.service';
import { Transaction } from '../database/entities/transaction.entity';
import { User } from '../database/entities/user.entity';
import { LedgerEntryType } from '../database/entities/wallet-ledger.entity';
import { Wallet } from '../database/entities/wallet.entity';
import { MonitoringService } from '../monitoring';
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
    private readonly db: DatabaseService,
    @InjectRepository(Wallet) private readonly walletRepository: Repository<Wallet>,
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
    console.log({ userId });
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

  async getTransactions(userId: string, page = 1, limit = 10): Promise<Paginated<Transaction>> {
    // const [transactions, total] = await this.transactionRepository.findAndCount({
    //   where: { user: { id: userId } },
    //   order: { createdAt: 'DESC' },
    //   skip: (page - 1) * limit,
    //   take: limit,
    // });

    // return {
    //   data: transactions,
    //   meta: {
    //     page,
    //     limit,
    //     total,
    //     pages: Math.ceil(total / limit),
    //     hasPrevious: page > 1,
    //     hasNext: page < Math.ceil(total / limit),
    //   },
    // };

    return this.db.getPaginatedData(
      this.transactionRepository,
      {
        limit: limit ?? 20,
        pageNo: page ?? 1,
        sortKey: 'createdAt',
        sortDir: SortDir.DESC,
      },
      { userId: userId },
    );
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
    if (amount <= 0) {
      throw new NotValidClientError({
        message: 'Invalid amount',
        code: ErrorCodes.INVALID_AMOUNT,
        context: 'Reserve Balance',
      });
    }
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

      const existing = await queryRunner.manager.findOne(Transaction, {
        where: { reference: transactionId },
      });

      if (existing) {
        return {
          wallet,
          transaction: existing,
          holdId: existing.id,
        };
      }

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
        idempotencyKey,
        metadata: {
          holdType: 'reserve',
          reservedAt: new Date().toISOString(),
          ...metadata,
        },
      });

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);

      await this.ledgerService.writeLedgerWithManager(
        queryRunner.manager,
        wallet.id,
        amount,
        LedgerEntryType.RESERVE, // or CONFIRM / RELEASE / CREDIT
        transactionId,
        Number(wallet.balance),
        idempotencyKey,
        {
          service: 'recharge',
          holdType: 'reserve',
          ...metadata,
        },
        description,
      );

      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      // await this.ledgerService.writeLedger(
      //   wallet.id,
      //   amount,
      //   LedgerEntryType.RESERVE,
      //   transactionId,
      //   Number(wallet.balance), // Balance doesn't change on reserve, only held increases
      //   idempotencyKey,
      //   {
      //     service: 'recharge',
      //     ...metadata,
      //   },
      //   description,
      // );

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

      if (transaction.status !== TransactionStatus.PROCESSING) {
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
          context: WalletService.name,
        });
      }

      // Deduct from total balance and release hold
      wallet.balance = Number(wallet.balance) - holdAmount;
      wallet.heldBalance = Number(wallet.heldBalance) - holdAmount;
      wallet.version += 1;

      if (wallet.heldBalance < 0) {
        throw new NotValidClientError({
          message: 'Invariant violation',
          code: ErrorCodes.INVALID_REQUEST,
          context: WalletService.name,
        });
      }

      // Update transaction status
      transaction.status = TransactionStatus.COMPLETED;
      transaction.completedAt = new Date();
      transaction.providerReferenceId = providerReferenceId;

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);

      await this.ledgerService.writeLedgerWithManager(
        queryRunner.manager,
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

      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      // await this.ledgerService.writeLedger(
      //   wallet.id,
      //   holdAmount,
      //   LedgerEntryType.CONFIRM,
      //   transactionId,
      //   Number(wallet.balance),
      //   transaction.idempotencyKey,
      //   {
      //     service: 'recharge',
      //     providerReferenceId,
      //   },
      // );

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

      // Idempotent handling
      if ([TransactionStatus.COMPLETED, TransactionStatus.FAILED].includes(transaction.status)) {
        return { wallet: transaction.wallet, transaction };
      }

      if (transaction.status !== TransactionStatus.PROCESSING) {
        throw new NotValidClientError({
          message: 'Invalid transaction state',
          code: ErrorCodes.INVALID_REQUEST,
          context: { status: transaction.status },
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

      if (wallet.heldBalance < 0) {
        throw new NotValidClientError({
          message: 'Invariant violation',
          code: ErrorCodes.INVALID_REQUEST,
          context: WalletService.name,
        });
      }

      // Update transaction status
      transaction.status = TransactionStatus.FAILED;
      transaction.metadata = {
        ...transaction.metadata,
        failureReason: failureReason || 'Hold released',
        releasedAt: new Date().toISOString(),
      };

      await queryRunner.manager.save(wallet);
      await queryRunner.manager.save(transaction);

      await this.ledgerService.writeLedgerWithManager(
        queryRunner.manager,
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

      await queryRunner.commitTransaction();

      // Write ledger entry (after main transaction commits)
      // await this.ledgerService.writeLedger(
      //   wallet.id,
      //   holdAmount,
      //   LedgerEntryType.RELEASE,
      //   transactionId,
      //   Number(wallet.balance),
      //   transaction.idempotencyKey,
      //   {
      //     service: 'recharge',
      //     failureReason: failureReason || 'Hold released',
      //   },
      // );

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
  async creditWallet(
    input: {
      userId: string;
      amount: number;
      description: string;
      reference?: string;
      metadata?: any;
      idempotencyKey?: string;
    },
    em?: EntityManager,
  ): Promise<{ wallet: Wallet; transaction: Transaction }> {
    const execute = async (manager: EntityManager) => {
      const wallet = await manager.findOne(Wallet, {
        where: { user: { id: input.userId } },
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

      wallet.balance = Number(wallet.balance) + input.amount;
      wallet.version += 1;

      const transaction = manager.create(Transaction, {
        user: { id: input.userId } as User,
        wallet,
        amount: input.amount,
        type: TransactionType.CREDIT,
        status: TransactionStatus.COMPLETED,
        description: input.description,
        reference: input.reference,
        provider: input.metadata?.provider || 'REFUND',
        metadata: input.metadata,
        idempotencyKey: input.idempotencyKey,
        completedAt: new Date(),
      });

      await manager.save(wallet);
      await manager.save(transaction);

      await this.ledgerService.writeLedger(
        {
          walletId: wallet.id,
          amount: input.amount,
          type: LedgerEntryType.CREDIT,
          referenceId: input.reference || transaction.id,
          balanceAfter: Number(wallet.balance),
          idempotencyKey: input.idempotencyKey,
          metadata: input.metadata,
          notes: input.description,
        },
        manager, // ← pass manager to ledger too
      );

      return { wallet, transaction };
    };

    const result = em ? await execute(em) : await this.dataSource.transaction(execute);

    // Invalidate cache — always outside transaction
    await this.cacheService.delCache(`wallet:${input.userId}`);

    return result;

    // const { userId, amount, description, reference, metadata, idempotencyKey } = input;
    // const queryRunner = this.dataSource.createQueryRunner();
    // await queryRunner.connect();
    // await queryRunner.startTransaction();

    // try {
    //   const wallet = await queryRunner.manager.findOne(Wallet, {
    //     where: { user: { id: userId } },
    //     lock: { mode: 'pessimistic_write' },
    //   });

    //   if (!wallet) {
    //     throw new NotFoundClientError({
    //       message: 'Wallet not found',
    //       code: ErrorCodes.WALLET_NOT_FOUND,
    //       context: {},
    //     });
    //   }

    //   if (wallet.status !== WalletStatus.ACTIVE) {
    //     throw new NotValidClientError({
    //       message: 'Wallet is not active',
    //       code: ErrorCodes.WALLET_NOT_ACTIVE,
    //       context: {},
    //     });
    //   }

    //   // Credit wallet
    //   wallet.balance = Number(wallet.balance) + amount;
    //   wallet.version += 1;

    //   // Create transaction record
    //   const transaction = this.transactionRepository.create({
    //     user: { id: userId } as User,
    //     wallet: wallet,
    //     amount,
    //     type: TransactionType.CREDIT,
    //     status: TransactionStatus.COMPLETED,
    //     description,
    //     reference,
    //     provider: metadata?.provider || 'REFUND',
    //     metadata,
    //     idempotencyKey,
    //     completedAt: new Date(),
    //   });

    //   await queryRunner.manager.save(wallet);
    //   await queryRunner.manager.save(transaction);

    //   // Write ledger entry (before main transaction commits)
    //   await this.ledgerService.writeLedger(
    //     wallet.id,
    //     amount,
    //     LedgerEntryType.CREDIT,
    //     reference || transaction.id,
    //     Number(wallet.balance),
    //     idempotencyKey,
    //     {
    //       service: metadata?.service || 'refund',
    //       reason: metadata?.reason,
    //       ...metadata,
    //     },
    //     description,
    //   );

    //   await queryRunner.commitTransaction();

    //   // Invalidate cache
    //   await this.cacheService.delCache(`wallet:${userId}`);

    //   this.monitor.log('info', 'Wallet credited', {
    //     userId,
    //     transactionId: transaction.id,
    //     amount,
    //     description,
    //     reference,
    //   });

    //   return { wallet, transaction };
    // } catch (error) {
    //   await queryRunner.rollbackTransaction();
    //   throw error;
    // } finally {
    //   await queryRunner.release();
    // }
  }
}
