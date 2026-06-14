import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { Between, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { Transaction } from '../database/entities/transaction.entity';

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  async createTransaction(
    userId: string,
    walletId: string,
    amount: number,
    type: TransactionType,
    description: string,
    status: TransactionStatus = TransactionStatus.PENDING,
    reference?: string,
    provider?: string,
    metadata?: any,
    category?: string,
  ): Promise<Transaction> {
    const transaction = this.transactionRepository.create({
      userId,
      walletId,
      amount,
      type,
      status,
      description,
      reference,
      provider,
      metadata,
      category,
    });

    return this.transactionRepository.save(transaction);
  }

  async updateTransactionStatus(
    transactionId: string,
    status: TransactionStatus,
    metadata?: any,
  ): Promise<Transaction> {
    const transaction = await this.transactionRepository.findOne({
      where: { id: transactionId },
    });

    if (!transaction) {
      throw new NotFoundClientError({
        message: 'Transaction not found',
        code: ErrorCodes.TRANSACTION_NOT_FOUND,
        context: {},
      });
    }

    transaction.status = status;

    if (status === TransactionStatus.COMPLETED) {
      transaction.completedAt = new Date();
    }

    if (metadata) {
      transaction.metadata = { ...transaction.metadata, ...metadata };
    }

    return this.transactionRepository.save(transaction);
  }

  async getUserTransactions(
    userId: string,
    page: number = 1,
    limit: number = 10,
    type?: TransactionType,
    status?: TransactionStatus,
    startDate?: Date,
    endDate?: Date,
  ): Promise<PaginatedResponseDto<Transaction>> {
    const skip = (page - 1) * limit;

    const where: any = { userId };

    if (type) {
      where.type = type;
    }

    if (status) {
      where.status = status;
    }

    if (startDate && endDate) {
      where.createdAt = Between(startDate, endDate);
    } else if (startDate) {
      where.createdAt = MoreThanOrEqual(startDate);
    } else if (endDate) {
      where.createdAt = LessThanOrEqual(endDate);
    }

    const [transactions, total] = await this.transactionRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip,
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

  async getTransactionById(transactionId: string): Promise<Transaction> {
    const transaction = await this.transactionRepository.findOne({
      where: { id: transactionId },
      relations: ['wallet', 'user'],
    });

    if (!transaction) {
      throw new NotFoundClientError({
        message: 'Transaction not found',
        code: ErrorCodes.TRANSACTION_NOT_FOUND,
        context: {},
      });
    }

    return transaction;
  }

  async getTransactionByReference(reference: string): Promise<Transaction> {
    const transaction = await this.transactionRepository.findOne({
      where: { reference },
      relations: ['wallet', 'user'],
    });

    if (!transaction) {
      throw new NotFoundClientError({
        message: 'Transaction not found',
        code: ErrorCodes.TRANSACTION_NOT_FOUND,
        context: {},
      });
    }

    return transaction;
  }

  async getWalletTransactions(
    walletId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<PaginatedResponseDto<Transaction>> {
    const skip = (page - 1) * limit;

    const [transactions, total] = await this.transactionRepository.findAndCount({
      where: { walletId },
      order: { createdAt: 'DESC' },
      skip,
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
}
