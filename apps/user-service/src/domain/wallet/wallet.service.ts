import { CacheService } from '@modules/cache/cache.service';
import { User } from '@modules/database/entities/user.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { Transaction } from '@modules/transactions/entities/transaction.entity';
import { TransactionsService } from '@modules/transactions/transactions.service';
import { MonitoringService } from '@monitoring';
import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { Currency, WalletStatus } from '@shared/enums/wallet.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import * as bcrypt from 'bcrypt';
import { DataSource, Repository } from 'typeorm';

@Injectable()
export class WalletService {
  constructor(
    private monitor: MonitoringService,
    private dataSource: DataSource,
    private cacheService: CacheService,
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

  async setPin(userId: string, pin: string): Promise<Wallet> {
    const wallet = await this.getWallet(userId);
    const hashedPin = await bcrypt.hash(pin, 10);

    wallet.pin = hashedPin;
    wallet.pinSet = true;

    return this.walletRepository.save(wallet);
  }

  async verifyPin(userId: string, pin: string): Promise<boolean> {
    const wallet = await this.getWallet(userId);

    if (!wallet.pin) {
      throw new NotValidClientError({
        message: 'PIN not set',
        code: ErrorCodes.INVALID_REQUEST,
        context: {},
      });
    }

    return bcrypt.compare(pin, wallet.pin);
  }

  async updateBalance(
    userId: string,
    amount: number,
    type: TransactionType,
    description: string,
    reference?: string,
    provider?: string,
    metadata?: any,
  ): Promise<{ wallet: Wallet; transaction: Partial<Transaction> }> {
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

      return { wallet, transaction: transaction as Partial<Transaction> };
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

  async transferFunds(senderId: string, receiverId: string, amount: number, pin: string, description?: string) {
    // Verify sender's PIN
    const isPinValid = await this.verifyPin(senderId, pin);
    if (!isPinValid) {
      throw new NotValidClientError({
        message: 'Invalid PIN',
        code: ErrorCodes.INVALID_REQUEST,
        context: {},
      });
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Get sender's wallet with lock
      const senderWallet = await queryRunner.manager.findOne(Wallet, {
        where: { user: { id: senderId } },
        lock: { mode: 'pessimistic_write' },
      });

      if (!senderWallet) {
        throw new NotFoundClientError({
          message: 'Sender wallet not found',
          code: ErrorCodes.WALLET_NOT_FOUND,
          context: {},
        });
      }
      if (senderWallet.balance < amount) {
        throw new NotValidClientError({
          message: 'Insufficient balance',
          code: ErrorCodes.INSUFFICIENT_BALANCE,
          context: {},
        });
      }

      // Get receiver's wallet with lock
      const receiverWallet = await queryRunner.manager.findOne(Wallet, {
        where: { user: { id: receiverId } },
        lock: { mode: 'pessimistic_write' },
      });

      if (!receiverWallet) {
        throw new NotFoundClientError({
          message: 'Receiver wallet not found',
          code: ErrorCodes.WALLET_NOT_FOUND,
          context: {},
        });
      }

      // Update balances
      senderWallet.balance -= amount;
      receiverWallet.balance += amount;

      senderWallet.version += 1;
      receiverWallet.version += 1;

      // Create transactions
      const senderTransaction = this.transactionRepository.create({
        user: { id: senderId } as User,
        wallet: senderWallet,
        amount,
        type: TransactionType.DEBIT,
        status: TransactionStatus.COMPLETED,
        description: description || `Transfer to user ${receiverId}`,
        metadata: { receiverId },
      });

      const receiverTransaction = this.transactionRepository.create({
        user: { id: receiverId } as User,
        wallet: receiverWallet,
        amount,
        type: TransactionType.CREDIT,
        status: TransactionStatus.COMPLETED,
        description: description || `Transfer from user ${senderId}`,
        metadata: { senderId },
      });

      await queryRunner.manager.save(senderWallet);
      await queryRunner.manager.save(receiverWallet);
      await queryRunner.manager.save(senderTransaction);
      await queryRunner.manager.save(receiverTransaction);

      await queryRunner.commitTransaction();

      return {
        senderTransaction,
        receiverTransaction,
        newBalance: senderWallet.balance,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
