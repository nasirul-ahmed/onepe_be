import { istToday, toNumber } from '@modules/back-office/back-office-sql';
import { OwnerAlertsService } from '@modules/back-office/owner-alerts.service';
import { UNOPENED_CARD } from '@modules/database/entities/scratch-card.entity';
import { REWARD_PROVIDER } from '@modules/reward-account/reward-account.service';
import { Injectable } from '@nestjs/common';
import { formatPaise } from '@shared/helpers/money';
import { DataSource } from 'typeorm';

/** Proves the rewards account from the records behind it. It only reads and reports; a person decides what to do. */
@Injectable()
export class RewardProofService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly alerts: OwnerAlertsService,
  ) {}

  /** What doesn't add up, in words; empty when everything does. */
  async differences(): Promise<string[]> {
    // One statement sees one moment, so rewards being paid right now can't look like a difference.
    const [row] = await this.dataSource.query(
      `SELECT a."balancePaise" - (SELECT COALESCE(sum("amountPaise"), 0) FROM reward_account_entries) AS balance_off,
              a."reservedPaise" - (SELECT COALESCE(sum("amountPaise"), 0) FROM scratch_cards WHERE ${UNOPENED_CARD}) AS reserved_off,
              (SELECT count(*) FROM (SELECT id, amount, "userId" FROM transactions WHERE provider = $1) t
                 FULL JOIN (SELECT "transactionId", "amountPaise", "userId" FROM reward_account_entries
                             WHERE "transactionId" IS NOT NULL) e ON e."transactionId" = t.id
                WHERE t.amount IS DISTINCT FROM -e."amountPaise" OR t."userId" IS DISTINCT FROM e."userId") AS unmatched
         FROM reward_account a`,
      [REWARD_PROVIDER],
    );
    const found: string[] = [];
    const [balanceOff, reservedOff, unmatched] = [row.balance_off, row.reserved_off, row.unmatched].map(toNumber);
    if (balanceOff) found.push(`the balance differs from its movements by ${formatPaise(Math.abs(balanceOff))}`);
    if (reservedOff) {
      found.push(`the money set aside differs from the unopened cards by ${formatPaise(Math.abs(reservedOff))}`);
    }
    if (unmatched) found.push(`rewards in wallets without a matching movement, or the other way round: ${unmatched}`);
    return found;
  }

  /** Tells the owner at most once a day. Returns what was found. */
  async check(): Promise<string[]> {
    const found = await this.differences();
    if (found.length) {
      await this.alerts.addOnce({
        kind: 'reward_account.mismatch',
        severity: 'error',
        entityType: 'reward_account',
        entityId: istToday(),
        summary: `The rewards account doesn't add up: ${found.join('; ')}.`,
      });
    }
    return found;
  }
}
