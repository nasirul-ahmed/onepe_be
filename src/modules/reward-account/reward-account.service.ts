import { PayoutKind, RewardEntryKind } from '@modules/database/entities/reward-account-entry.entity';
import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { UNOPENED_CARD } from '@modules/database/entities/scratch-card.entity';
import { WalletService } from '@modules/wallet/wallet.service';
import { Injectable } from '@nestjs/common';
import { financialYearStart } from '@shared/helpers/india-time';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, EntityManager } from 'typeorm';

/** `transactions.provider` of every reward, so reports can tell reward money from money customers paid in. */
export const REWARD_PROVIDER = 'REWARD';

/** Too little free money for this reward. The caller's transaction must roll back. */
export class RewardAccountEmpty extends Error {
  constructor() {
    super('The rewards account has too little free money');
  }
}

/** Adding or taking out money isn't possible; the message is for staff. */
export class RewardAccountRefused extends Error {}

/** How each reward appears on the user's side. The keys must never change: they stop a second payment. */
const PAYOUTS: Record<PayoutKind, { key: string; reference: string; idField: string; description: string }> = {
  scratch_card: { key: 'scratch', reference: 'RWD', idField: 'cardId', description: 'Scratch card reward' },
  invite: { key: 'invite', reference: 'INV', idField: 'referralId', description: 'Invite reward' },
};

export interface RewardPayout {
  kind: PayoutKind;
  /** The scratch card's or invite's id. One payment per kind and source, ever. */
  sourceId: string;
  userId: string;
  amountPaise: number;
  trigger: RewardTrigger;
  /** The money was set aside earlier with `reserve`. */
  isReserved: boolean;
}

/** An approved request to add or take out money. */
export interface StaffMovement {
  moneyActionId: string;
  amountPaise: number;
  bankReference: string | null;
  note: string;
}

interface Entry {
  kind: RewardEntryKind;
  amountPaise: number;
  balanceAfterPaise: string;
  sourceId: string;
  userId?: string;
  transactionId?: string;
  bankReference?: string | null;
  note?: string;
}

/**
 * The company account that pays every reward (docs/plan-company-rewards-account.md). Nothing else may credit a wallet
 * with reward money.
 *
 * Money rules:
 * - All methods that move money run in the caller's transaction, so both sides are kept or neither is.
 * - Free money is the balance minus what is set aside. Every change is one conditional UPDATE, so requests that arrive
 *   together can't spend the same rupee, and a CHECK keeps the account from going below zero.
 * - Lock order: the account row always comes last, after the wallet. It is shared by all rewards, so hold it briefly.
 */
@Injectable()
export class RewardAccountService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
  ) {}

  /** What new rewards can use right now. Only a hint: `reserve` and `pay` decide. */
  async freePaise(m: EntityManager = this.dataSource.manager): Promise<number> {
    const [row] = await m.query(`SELECT "balancePaise" - "reservedPaise" AS free FROM reward_account`);
    return Number(row.free);
  }

  async yearlyLimitPaise(): Promise<number> {
    const [row] = await this.dataSource.query(`SELECT "yearlyLimitPaise" FROM reward_account`);
    return Number(row.yearlyLimitPaise);
  }

  /** Sets money aside for a reward that is paid later. */
  async reserve(m: EntityManager, amountPaise: number): Promise<void> {
    const [rows] = await m.query(
      `UPDATE reward_account SET "reservedPaise" = "reservedPaise" + $1, "updatedAt" = now()
        WHERE "balancePaise" - "reservedPaise" >= $1 RETURNING id`,
      [amountPaise],
    );
    if (!rows.length) throw new RewardAccountEmpty();
  }

  /** Frees money set aside for a reward that will not be paid. */
  async release(m: EntityManager, amountPaise: number): Promise<void> {
    await m.query(`UPDATE reward_account SET "reservedPaise" = "reservedPaise" - $1, "updatedAt" = now()`, [
      amountPaise,
    ]);
  }

  /**
   * How much more this user may get this financial year; unopened cards count as received. Keeps the user's wallet
   * locked, so two rewards at once can't use the same room. Opening a card never asks: it was counted when given.
   */
  async roomThisYear(m: EntityManager, userId: string): Promise<number> {
    await m.query(`SELECT id FROM wallets WHERE "userId" = $1 FOR UPDATE`, [userId]);
    const [row] = await m.query(
      `SELECT a."yearlyLimitPaise"
              + (SELECT COALESCE(sum("amountPaise"), 0) FROM reward_account_entries
                  WHERE "userId" = $1 AND "createdAt" >= ${financialYearStart()})
              - (SELECT COALESCE(sum("amountPaise"), 0) FROM scratch_cards WHERE "userId" = $1 AND ${UNOPENED_CARD}) AS room
         FROM reward_account a`,
      [userId],
    );
    return Number(row.room);
  }

  /** Moves a reward from the company account to the user's wallet. */
  async pay(m: EntityManager, payout: RewardPayout): Promise<void> {
    const { kind, sourceId, userId, amountPaise, trigger, isReserved } = payout;
    const { key, reference, idField, description } = PAYOUTS[kind];
    const { transaction } = await this.walletService.creditWallet(
      {
        userId,
        amount: amountPaise,
        description,
        reference: `${reference}_${sourceId}`,
        idempotencyKey: `${key}:${sourceId}`,
        metadata: { provider: REWARD_PROVIDER, trigger, [idField]: sourceId },
      },
      m,
    );
    const balanceAfterPaise = await this.takeOut(m, amountPaise, isReserved ? amountPaise : 0);
    if (balanceAfterPaise === null) throw new RewardAccountEmpty();
    await this.write(m, {
      kind,
      amountPaise: -amountPaise,
      balanceAfterPaise,
      sourceId,
      userId,
      transactionId: transaction.id,
    });
  }

  async addMoney(m: EntityManager, movement: StaffMovement & { bankReference: string }): Promise<void> {
    const { moneyActionId, amountPaise, bankReference, note } = movement;
    const [[account]] = await m.query(
      `UPDATE reward_account SET "balancePaise" = "balancePaise" + $1, "updatedAt" = now() RETURNING "balancePaise"`,
      [amountPaise],
    );
    // Read under the account's lock, so the same transfer approved twice at once is refused with a clear message.
    if (await this.isReferenceUsed(bankReference, m)) {
      throw new RewardAccountRefused(`The bank transfer ${bankReference} was already added.`);
    }
    await this.write(m, {
      kind: 'funding',
      amountPaise,
      balanceAfterPaise: account.balancePaise,
      sourceId: moneyActionId,
      bankReference,
      note,
    });
  }

  /** Takes out free money only. What is set aside for scratch cards stays. */
  async withdraw(m: EntityManager, movement: StaffMovement): Promise<void> {
    const { moneyActionId, amountPaise, bankReference, note } = movement;
    const balanceAfterPaise = await this.takeOut(m, amountPaise, 0);
    if (balanceAfterPaise === null) {
      throw new RewardAccountRefused(`Only ${formatPaise(await this.freePaise(m))} is free to take out.`);
    }
    await this.write(m, {
      kind: 'withdrawal',
      amountPaise: -amountPaise,
      balanceAfterPaise,
      sourceId: moneyActionId,
      bankReference,
      note,
    });
  }

  async isReferenceUsed(bankReference: string, m: EntityManager = this.dataSource.manager): Promise<boolean> {
    const rows = await m.query(`SELECT 1 FROM reward_account_entries WHERE kind = 'funding' AND "bankReference" = $1`, [
      bankReference,
    ]);
    return rows.length > 0;
  }

  /** Returns the new balance, or null when there is too little. `fromReserved` is the part that was set aside. */
  private async takeOut(m: EntityManager, amountPaise: number, fromReserved: number): Promise<string | null> {
    const [rows] = await m.query(
      `UPDATE reward_account
          SET "balancePaise" = "balancePaise" - $1, "reservedPaise" = "reservedPaise" - $2, "updatedAt" = now()
        WHERE "balancePaise" - "reservedPaise" + $2 >= $1 RETURNING "balancePaise"`,
      [amountPaise, fromReserved],
    );
    return rows[0]?.balancePaise ?? null;
  }

  private async write(m: EntityManager, entry: Entry): Promise<void> {
    await m.query(
      `INSERT INTO reward_account_entries
              (kind, "amountPaise", "balanceAfterPaise", "sourceId", "userId", "transactionId", "bankReference", note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        entry.kind,
        entry.amountPaise,
        entry.balanceAfterPaise,
        entry.sourceId,
        entry.userId ?? null,
        entry.transactionId ?? null,
        entry.bankReference ?? null,
        entry.note ?? null,
      ],
    );
  }
}
