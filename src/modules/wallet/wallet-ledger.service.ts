import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { EntityManager, Repository } from 'typeorm';
import { LedgerEntryType, WalletLedger } from '../database/entities/wallet-ledger.entity';
import { MonitoringService } from '../monitoring';

/**
 * WalletLedgerService — immutable append-only ledger writer.
 *
 * This service records all wallet transactions as immutable ledger entries.
 * Ledger is the source of truth for financial auditability.
 *
 * Key principles:
 * - Entries are NEVER updated or deleted
 * - An idempotencyKey can be written once; a second write aborts the caller's transaction
 * - Balance is derived from ledger, not stored directly
 * - Business context (operator, circle, etc.) stored as JSONB metadata
 */
@Injectable()
export class WalletLedgerService {
  constructor(
    @InjectRepository(WalletLedger)
    private readonly ledgerRepository: Repository<WalletLedger>,
    private readonly monitor: MonitoringService,
  ) {}

  async writeLedgerWithManager(
    input: {
      walletId: string;
      amount: number;
      type: LedgerEntryType;
      referenceId: string;
      balanceAfter: number;
      idempotencyKey?: string;
      metadata?: Record<string, any>;
      notes?: string;
    },
    manager: EntityManager,
  ): Promise<WalletLedger> {
    const { walletId, amount, type, referenceId, balanceAfter, idempotencyKey, metadata, notes } = input;

    // Idempotency check WITH SAME MANAGER
    if (idempotencyKey) {
      const existing = await manager.findOne(WalletLedger, {
        where: { idempotencyKey, walletId },
      });

      if (existing) throw this.duplicateEntry({ walletId, idempotencyKey, type, amount, referenceId });
    }

    const entry = manager.create(WalletLedger, {
      walletId,
      amount,
      type,
      referenceId,
      balanceAfter,
      idempotencyKey,
      metadata: metadata || {},
      notes,
    });

    const savedEntry = await manager.save(entry);

    this.monitor.info('Ledger entry created (TX)', {
      data: {
        walletId,
        entryId: savedEntry.id,
        type,
        amount,
        balanceAfter,
        referenceId,
        idempotencyKey,
      },
    });

    return savedEntry;
  }

  /**
   * Write a ledger entry (immutable append-only operation)
   *
   * @param walletId Wallet UUID
   * @param amount Entry amount (always positive)
   * @param type Entry type (RESERVE, CONFIRM, RELEASE, CREDIT, ADJUSTMENT)
   * @param referenceId Transaction/operation ID
   * @param balanceAfter Wallet balance after this entry
   * @param idempotencyKey Prevent duplicate entries
   * @param metadata Business context (JSONB)
   * @returns Created ledger entry
   */
  async writeLedger(
    input: {
      walletId: string;
      amount: number;
      type: LedgerEntryType;
      referenceId: string;
      balanceAfter: number;
      idempotencyKey?: string;
      metadata?: Record<string, any>;
      notes?: string;
    },
    manager?: EntityManager,
  ): Promise<WalletLedger> {
    const { walletId, amount, type, referenceId, balanceAfter, idempotencyKey, metadata, notes } = input;

    // Use passed manager (shared transaction) or fall back to own repository
    const repo = manager ? manager.getRepository(WalletLedger) : this.ledgerRepository;

    // Idempotency check — uses same transaction context
    if (idempotencyKey) {
      const existing = await repo.findOne({
        where: { idempotencyKey, walletId },
      });

      if (existing) throw this.duplicateEntry({ walletId, idempotencyKey, type, amount, referenceId });
    }

    const entry = repo.create({
      walletId,
      amount,
      type,
      referenceId,
      balanceAfter,
      idempotencyKey,
      metadata: metadata ?? {},
      notes,
    });

    const savedEntry = await repo.save(entry);

    this.monitor.info('Ledger entry created', {
      data: {
        walletId,
        entryId: savedEntry.id,
        type,
        amount,
        balanceAfter,
        referenceId,
        idempotencyKey,
      },
    });

    return savedEntry;
  }

  /**
   * Get ledger entries for a wallet (for audit)
   *
   * @param walletId Wallet UUID
   * @param limit Max entries to return
   * @param offset Pagination offset
   * @returns Array of ledger entries (newest first)
   */
  /**
   * Every caller writes its ledger entry in the same transaction as the wallet change it records. An entry that
   * already exists therefore means the operation was applied before, and committing the wallet change again
   * would leave it unexplained by the ledger. The caller's transaction must roll back.
   */
  private duplicateEntry(data: Record<string, unknown>): NotValidServerError {
    this.monitor.error('Ledger entry already exists for a money operation being applied now', { data });
    return new NotValidServerError({
      message: ErrorMessages[ErrorCodes.LEDGER_INVARIANT_VIOLATION],
      code: ErrorCodes.LEDGER_INVARIANT_VIOLATION,
      context: data,
    });
  }

  async getLedgerEntries(walletId: string, limit: number = 100, offset: number = 0): Promise<WalletLedger[]> {
    return this.ledgerRepository.find({
      where: { walletId },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
  }

  /**
   * Verify ledger balance (audit check)
   *
   * Sums all ledger entries to verify current wallet balance.
   * Used for reconciliation and audit.
   *
   * @param walletId Wallet UUID
   * @returns Calculated balance from ledger
   */
  async verifyLedgerBalance(walletId: string): Promise<number> {
    const entries = await this.ledgerRepository.find({
      where: { walletId },
      order: { createdAt: 'ASC' },
    });

    let balance = 0;

    for (const entry of entries) {
      const amount = Number(entry.amount);

      switch (entry.type) {
        case LedgerEntryType.RESERVE:
          // Reserve moves from available to held (no balance change)
          break;
        case LedgerEntryType.CONFIRM:
          // Confirm deducts from held (final debit)
          balance -= amount;
          break;
        case LedgerEntryType.RELEASE:
          // Release returns held amount (no balance change)
          break;
        case LedgerEntryType.CREDIT:
          // Credit adds to balance
          balance += amount;
          break;
        case LedgerEntryType.ADJUSTMENT:
          // Adjustment (reconciliation correction)
          balance += amount; // Assume positive is credit, negative is debit
          break;
      }
    }

    return balance;
  }

  /**
   * Get last balance snapshot from ledger
   *
   * @param walletId Wallet UUID
   * @returns Last known balance after a completed entry
   */
  async getLastBalanceSnapshot(walletId: string): Promise<number> {
    const lastEntry = await this.ledgerRepository.findOne({
      where: { walletId },
      order: { createdAt: 'DESC' },
    });

    if (!lastEntry) {
      return 0;
    }

    return Number(lastEntry.balanceAfter);
  }

  /**
   * Find entry by reference ID (for status checking)
   *
   * @param walletId Wallet UUID
   * @param referenceId Transaction/operation ID
   * @returns All ledger entries for this reference
   */
  async findByReference(walletId: string, referenceId: string): Promise<WalletLedger[]> {
    return this.ledgerRepository.find({
      where: { walletId, referenceId },
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Audit report: all entries in a date range
   *
   * @param walletId Wallet UUID
   * @param startDate Start of range
   * @param endDate End of range
   * @returns Matching ledger entries
   */
  async getAuditReport(walletId: string, startDate: Date, endDate: Date): Promise<WalletLedger[]> {
    return this.ledgerRepository.find({
      where: {
        walletId,
        createdAt: {
          '>=': startDate,
          '<=': endDate,
        } as any,
      },
      order: { createdAt: 'ASC' },
    });
  }
}
