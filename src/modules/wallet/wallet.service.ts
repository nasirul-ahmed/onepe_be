import { DatabaseService, Paginated, SortDir } from '@modules/database/database.service';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { LockType } from '@shared/constants/lock-types';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { Currency, WalletStatus } from '@shared/enums/wallet.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager, Repository } from 'typeorm';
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

/**
 * Ledger key for one step of a hold. Built from the transaction reference, which is required and unique, so it is
 * never "undefined_reserve". Recharges set idempotencyKey = reference, so keys written before M9 are identical.
 */
const holdLedgerKey = (reference: string, step: LedgerEntryType) => `${reference}_${step}`;

@Injectable()
export class WalletService {
  constructor(
    private monitor: MonitoringService,
    private dataSource: DataSource,
    private ledgerService: WalletLedgerService,
    private readonly db: DatabaseService,
    @InjectRepository(Wallet) private readonly walletRepository: Repository<Wallet>,
    @InjectRepository(WalletTopups) private readonly walletTopupRepository: Repository<WalletTopups>,
    @InjectRepository(Transaction) private readonly transactionRepository: Repository<Transaction>,
  ) {}

  /** Pass `manager` to create it in the caller's transaction, so a user never exists without a wallet. */
  async createWallet(userId: string, manager?: EntityManager): Promise<Wallet> {
    const repo = manager ? manager.getRepository(Wallet) : this.walletRepository;
    const wallet = repo.create({
      user: { id: userId } as User,
      balance: 0,
      status: WalletStatus.ACTIVE,
      currency: Currency.INR,
    });

    return repo.save(wallet);
  }

  /**
   * Display read of the balance fields. One query on the unique userId index; no user relation and no
   * cache (Postgres answers in well under a millisecond, and a cache-aside copy can serve a stale balance).
   * Money-moving methods never use this: they read the wallet row under a pessimistic lock.
   */
  async getWallet(userId: string): Promise<Pick<Wallet, 'id' | 'balance' | 'heldBalance'>> {
    const wallet = await this.walletRepository.findOne({
      where: { userId },
      select: { id: true, balance: true, heldBalance: true },
    });
    if (!wallet) {
      throw new NotFoundClientError({
        message: 'Wallet not found',
        code: ErrorCodes.WALLET_NOT_FOUND,
        context: {},
      });
    }
    return wallet;
  }

  async getTransactions(userId: string, page = 1, limit = 10): Promise<Paginated<Transaction>> {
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

  async getWalletTopupHistory(userId: string, page = 1, limit = 10): Promise<Paginated<WalletTopups>> {
    return this.db.getPaginatedData(
      this.walletTopupRepository,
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

  /*
   * Money rules for holds (docs/m9-money-correctness.md):
   *   - heldBalance is the sum of the wallet's open (processing) debits, and 0 <= heldBalance <= balance.
   *   - A hold ends exactly once: CONFIRM (debit) or RELEASE (back to available), never both.
   * Lock order, in every money operation: the wallet row first, then the transaction row, then the order row.
   * One order means no deadlock cycle, and every operation on a wallet queues on that one row. Balances are
   * changed with relative SQL under that lock, never by saving numbers computed from an earlier read.
   */

  /**
   * Moves an amount from available to held. Replaying the same `transactionId` returns the original hold and
   * changes nothing. Pass `manager` to run inside the caller's transaction (recharge initiation inserts the
   * order in the same one).
   */
  async reserveBalance(
    input: {
      userId: string;
      amount: number;
      transactionId: string;
      description?: string;
      idempotencyKey?: string;
      metadata?: Record<string, any>;
    },
    manager?: EntityManager,
  ): Promise<ReserveBalanceResult> {
    const { userId, amount, transactionId, description, idempotencyKey, metadata = {} } = input;
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new NotValidClientError({
        message: 'Invalid amount',
        code: ErrorCodes.INVALID_AMOUNT,
        context: 'Reserve Balance',
      });
    }

    const result = await this.inTransaction(manager, async (m) => {
      const wallet = await this.lockWallet(m, { userId });

      // Checked under the wallet lock, before anything changes: a concurrent duplicate waits on the lock and
      // then finds this row.
      const existing = await m.findOne(Transaction, { where: { reference: transactionId } });
      if (existing) {
        if (existing.walletId !== wallet.id || existing.type !== TransactionType.DEBIT) {
          throw new NotValidClientError({
            message: 'Reference already used by another transaction',
            code: ErrorCodes.DUPLICATE_TRANSACTION,
            context: { transactionId },
          });
        }
        return { wallet, transaction: existing, holdId: existing.id, replayed: true };
      }

      const availableBalance = Number(wallet.balance) - Number(wallet.heldBalance);
      if (availableBalance < amount) {
        throw new NotValidClientError({
          // amount and availableBalance are paise; the message is user-facing, so format them as rupees.
          message: `Insufficient available balance. Required: ${formatPaise(amount)}, Available: ${formatPaise(availableBalance)}`,
          code: ErrorCodes.INSUFFICIENT_BALANCE,
          context: { availableBalance, requiredAmount: amount },
        });
      }

      await this.moveFunds(m, wallet, { balance: 0, held: amount });

      const transaction = await m.save(
        m.create(Transaction, {
          userId,
          walletId: wallet.id,
          amount,
          type: TransactionType.DEBIT,
          status: TransactionStatus.PROCESSING,
          description: description || `Balance reserved for transaction`,
          reference: transactionId,
          idempotencyKey,
          metadata: { holdType: 'reserve', reservedAt: new Date().toISOString(), ...metadata },
        }),
      );

      await this.ledgerService.writeLedgerWithManager(
        {
          walletId: wallet.id,
          amount,
          type: LedgerEntryType.RESERVE,
          referenceId: transactionId,
          balanceAfter: availableBalance - amount,
          idempotencyKey: holdLedgerKey(transactionId, LedgerEntryType.RESERVE),
          notes: description,
          metadata: { service: metadata.serviceType || 'recharge', holdType: LedgerEntryType.RESERVE, ...metadata },
        },
        m,
      );

      return { wallet, transaction, holdId: transaction.id, replayed: false };
    });

    if (!result.replayed) {
      this.monitor.log('info', 'Wallet balance reserved', { userId, transactionId, amount });
    }
    return { wallet: result.wallet, transaction: result.transaction, holdId: result.holdId };
  }

  /**
   * Ends a hold as a debit (the recharge succeeded): balance and heldBalance both drop by the hold amount.
   * Already confirmed: returns without change. Already released: HOLD_STATE_CONFLICT, because the provider and
   * the wallet now disagree and a person has to reconcile it.
   */
  async confirmHold(
    transactionId: string,
    providerReferenceId?: string,
    provider?: string,
    manager?: EntityManager,
  ): Promise<{ wallet: Wallet; transaction: Transaction; applied: boolean }> {
    const result = await this.inTransaction(manager, async (m) => {
      const { wallet, transaction } = await this.lockHold(m, transactionId);

      if (transaction.status === TransactionStatus.COMPLETED) return { wallet, transaction, applied: false };
      this.assertOpenHold(transaction, 'confirm');

      const holdAmount = Number(transaction.amount);
      await this.moveFunds(m, wallet, { balance: -holdAmount, held: -holdAmount });
      await this.closeHold(m, transaction, {
        status: TransactionStatus.COMPLETED,
        provider,
        providerReferenceId,
        completedAt: new Date(),
      });

      await this.ledgerService.writeLedgerWithManager(
        {
          walletId: wallet.id,
          amount: holdAmount,
          type: LedgerEntryType.CONFIRM,
          referenceId: transactionId,
          balanceAfter: Number(wallet.balance),
          idempotencyKey: holdLedgerKey(transactionId, LedgerEntryType.CONFIRM),
          notes: transaction.description,
          metadata: { service: transaction.metadata?.serviceType, providerReferenceId },
        },
        m,
      );

      return { wallet, transaction, applied: true };
    });

    if (result.applied) {
      this.monitor.log('info', 'Wallet hold confirmed', {
        userId: result.transaction.userId,
        transactionId,
        amount: Number(result.transaction.amount),
        providerReferenceId,
      });
    }
    return result;
  }

  /**
   * Ends a hold by returning it to available (the recharge failed); balance is unchanged.
   * Already released: returns without change. Already confirmed: HOLD_STATE_CONFLICT (see confirmHold).
   */
  async releaseHold(
    transactionId: string,
    failureReason?: string,
    manager?: EntityManager,
  ): Promise<{ wallet: Wallet; transaction: Transaction; applied: boolean }> {
    const result = await this.inTransaction(manager, async (m) => {
      const { wallet, transaction } = await this.lockHold(m, transactionId);

      if (transaction.status === TransactionStatus.FAILED) return { wallet, transaction, applied: false };
      this.assertOpenHold(transaction, 'release');

      const holdAmount = Number(transaction.amount);
      await this.moveFunds(m, wallet, { balance: 0, held: -holdAmount });
      await this.closeHold(m, transaction, {
        status: TransactionStatus.FAILED,
        // The description keeps saying what the payment was for: users read it in their history.
        metadata: { ...transaction.metadata, failureReason, releasedAt: new Date().toISOString() },
      });

      await this.ledgerService.writeLedgerWithManager(
        {
          walletId: wallet.id,
          amount: holdAmount,
          type: LedgerEntryType.RELEASE,
          referenceId: transactionId,
          balanceAfter: Number(wallet.balance),
          idempotencyKey: holdLedgerKey(transactionId, LedgerEntryType.RELEASE),
          notes: failureReason,
          metadata: { service: transaction.metadata?.serviceType, failureReason },
        },
        m,
      );

      return { wallet, transaction, applied: true };
    });

    if (result.applied) {
      this.monitor.log('info', 'Wallet hold released', {
        userId: result.transaction.userId,
        transactionId,
        amount: Number(result.transaction.amount),
        failureReason,
      });
    }
    return result;
  }

  /** Runs `work` in the caller's transaction, or in a new one that commits, rolls back and releases itself. */
  private inTransaction<T>(manager: EntityManager | undefined, work: (m: EntityManager) => Promise<T>): Promise<T> {
    return manager ? work(manager) : this.dataSource.transaction(work);
  }

  /**
   * `requireActive: false` is for ending a hold that already exists: a wallet frozen while a recharge is in flight
   * must still be able to settle it, or the funds stay held forever. New holds and credits need an active wallet.
   */
  private async lockWallet(
    m: EntityManager,
    where: { userId: string } | { id: string },
    requireActive = true,
  ): Promise<Wallet> {
    const wallet = await m.findOne(Wallet, { where, lock: { mode: LockType.PESSIMISTIC_WRITE } });
    if (!wallet) {
      throw new NotFoundClientError({ message: 'Wallet not found', code: ErrorCodes.WALLET_NOT_FOUND, context: {} });
    }
    if (requireActive && wallet.status !== WalletStatus.ACTIVE) {
      throw new NotValidClientError({
        message: 'Wallet is not active',
        code: ErrorCodes.WALLET_NOT_ACTIVE,
        context: {},
      });
    }
    return wallet;
  }

  /**
   * Locks a hold in the standard order: the transaction's walletId is read first without a lock (it never
   * changes), then the wallet row is locked, then the transaction row, whose status is only trusted after that.
   */
  private async lockHold(m: EntityManager, reference: string): Promise<{ wallet: Wallet; transaction: Transaction }> {
    const ref = await m.findOne(Transaction, { where: { reference }, select: { id: true, walletId: true } });
    if (!ref) {
      throw new NotFoundClientError({
        message: 'Transaction not found',
        code: ErrorCodes.TRANSACTION_NOT_FOUND,
        context: { reference },
      });
    }
    const wallet = await this.lockWallet(m, { id: ref.walletId }, false);
    const transaction = await m.findOneOrFail(Transaction, {
      where: { id: ref.id },
      lock: { mode: LockType.PESSIMISTIC_WRITE },
    });
    return { wallet, transaction };
  }

  private assertOpenHold(transaction: Transaction, attempted: 'confirm' | 'release'): void {
    if (transaction.status === TransactionStatus.PROCESSING && transaction.type === TransactionType.DEBIT) return;
    this.monitor.error('Hold already ended in a different state', {
      data: { reference: transaction.reference, status: transaction.status, attempted },
    });
    throw new NotValidServerError({
      message: ErrorMessages[ErrorCodes.HOLD_STATE_CONFLICT],
      code: ErrorCodes.HOLD_STATE_CONFLICT,
      context: { reference: transaction.reference, status: transaction.status, attempted },
    });
  }

  /**
   * Applies a change to balance and heldBalance in one relative UPDATE that only succeeds if
   * 0 <= heldBalance <= balance still holds afterwards, and copies the result onto `wallet`.
   * Callers have already checked the business rule; no row here means the invariant itself would break.
   */
  private async moveFunds(m: EntityManager, wallet: Wallet, delta: { balance: number; held: number }): Promise<void> {
    const result = await m
      .createQueryBuilder()
      .update(Wallet)
      .set({
        balance: () => 'balance + :dBalance',
        heldBalance: () => '"heldBalance" + :dHeld',
        version: () => 'version + 1',
      })
      .where('id = :id', { id: wallet.id })
      .andWhere('"heldBalance" + :dHeld >= 0 AND "heldBalance" + :dHeld <= balance + :dBalance')
      .setParameters({ dBalance: delta.balance, dHeld: delta.held })
      .returning(['balance', 'heldBalance', 'version'])
      .execute();

    if (result.affected !== 1) {
      throw new NotValidServerError({
        message: 'Wallet balance invariant would be violated',
        code: ErrorCodes.LEDGER_INVARIANT_VIOLATION,
        context: { walletId: wallet.id, ...delta },
      });
    }
    const [row] = result.raw as { balance: string; heldBalance: string; version: number }[];
    wallet.balance = Number(row.balance);
    wallet.heldBalance = Number(row.heldBalance);
    wallet.version = Number(row.version);
  }

  /** Ends a hold only if it is still processing; the row is locked, so anything else is a bug. */
  private async closeHold(m: EntityManager, transaction: Transaction, changes: Partial<Transaction>): Promise<void> {
    const result = await m.update(Transaction, { id: transaction.id, status: TransactionStatus.PROCESSING }, changes);
    if (result.affected !== 1) {
      throw new NotValidServerError({
        message: ErrorMessages[ErrorCodes.HOLD_STATE_CONFLICT],
        code: ErrorCodes.HOLD_STATE_CONFLICT,
        context: { reference: transaction.reference },
      });
    }
    Object.assign(transaction, changes);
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
        provider: input.metadata?.provider || 'WALLET_LOAD',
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

    return result;
  }
}
