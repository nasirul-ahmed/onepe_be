import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The company rewards account (docs/plan-company-rewards-account.md, RW1). Rewards given before it existed are copied
 * in, with an opening amount that covers them and the scratch cards still unopened. Without any, the account starts at
 * ₹0 and no reward is given until money is added. Stop the servers first: older code pays rewards past the account.
 */
export class RewardAccount1799100000000 implements MigrationInterface {
  name = 'RewardAccount1799100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "reward_account" ("id" smallint NOT NULL DEFAULT '1', "balancePaise" bigint NOT NULL DEFAULT '0', "reservedPaise" bigint NOT NULL DEFAULT '0', "lowBalancePaise" bigint NOT NULL DEFAULT '50000', "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_reward_account_low_balance" CHECK ("lowBalancePaise" >= 0), CONSTRAINT "CHK_reward_account_amounts" CHECK ("reservedPaise" >= 0 AND "reservedPaise" <= "balancePaise"), CONSTRAINT "CHK_reward_account_single" CHECK ("id" = 1), CONSTRAINT "PK_reward_account" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "reward_account_entries" ("id" BIGSERIAL NOT NULL, "kind" character varying(16) NOT NULL, "amountPaise" bigint NOT NULL, "balanceAfterPaise" bigint NOT NULL, "sourceId" character varying(64) NOT NULL, "userId" uuid, "transactionId" uuid, "bankReference" character varying(64), "note" character varying(1000), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_reward_account_entries_transaction" UNIQUE ("transactionId"), CONSTRAINT "UQ_reward_account_entries_source" UNIQUE ("kind", "sourceId"), CONSTRAINT "CHK_reward_account_entries_funding" CHECK ("kind" <> 'funding' OR "bankReference" IS NOT NULL), CONSTRAINT "CHK_reward_account_entries_payout" CHECK (("kind" IN ('scratch_card', 'invite')) = ("userId" IS NOT NULL AND "transactionId" IS NOT NULL)), CONSTRAINT "CHK_reward_account_entries_balance" CHECK ("balanceAfterPaise" >= 0), CONSTRAINT "CHK_reward_account_entries_sign" CHECK (("kind" IN ('opening', 'funding') AND "amountPaise" > 0) OR ("kind" IN ('withdrawal', 'scratch_card', 'invite') AND "amountPaise" < 0)), CONSTRAINT "PK_reward_account_entries" PRIMARY KEY ("id"), CONSTRAINT "FK_reward_account_entries_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_reward_account_entries_transaction" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reward_account_entries_created" ON "reward_account_entries" ("createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reward_account_entries_user" ON "reward_account_entries" ("userId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_reward_account_entries_funding_reference" ON "reward_account_entries" ("bankReference") WHERE "kind" = 'funding'`,
    );
    await queryRunner.query(`
      CREATE FUNCTION "reward_account_entries_insert_only"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'reward_account_entries is insert-only (% rejected)', TG_OP;
      END;
      $$`);
    await queryRunner.query(
      `CREATE TRIGGER "TRG_reward_account_entries_insert_only" BEFORE UPDATE OR DELETE ON "reward_account_entries" FOR EACH ROW EXECUTE FUNCTION "reward_account_entries_insert_only"()`,
    );

    await this.copyPastRewards(queryRunner);

    // The bank must hold this money too. Null or 0 on days from before the account.
    await queryRunner.query(`ALTER TABLE "daily_money_snapshots" ADD "rewardAccountPaise" bigint`);
    await queryRunner.query(`ALTER TABLE "daily_bank_checks" ADD "rewardAccountPaise" bigint NOT NULL DEFAULT '0'`);

    await queryRunner.query(`DROP INDEX "public"."UQ_cms_owner_alerts_once"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_owner_alerts_once" ON "cms_owner_alerts" ("kind", "entityId") WHERE kind IN ('bank_check.overdue', 'reward_account.low')`,
    );
  }

  private async copyPastRewards(queryRunner: QueryRunner): Promise<void> {
    // Nobody may scratch a card or use an invite between counting and copying.
    await queryRunner.query(`LOCK TABLE "scratch_cards", "referrals", "transactions" IN SHARE ROW EXCLUSIVE MODE`);

    const [past] = await queryRunner.query(
      `SELECT count(*)::int AS rewards,
              count(*) FILTER (WHERE "idempotencyKey" LIKE 'scratch:%' OR "idempotencyKey" LIKE 'invite:%')::int AS known,
              COALESCE(sum(amount), 0)::bigint AS paid,
              (SELECT COALESCE(sum("amountPaise"), 0) FROM "scratch_cards" WHERE "scratchedAt" IS NULL)::bigint AS reserved
         FROM "transactions" WHERE "provider" = 'REWARD'`,
    );
    if (past.rewards !== past.known) {
      throw new Error(
        `Migration stopped, nothing changed: ${past.rewards - past.known} rewards have an unknown source.`,
      );
    }
    await queryRunner.query(`INSERT INTO "reward_account" ("balancePaise", "reservedPaise") VALUES ($1, $1)`, [
      past.reserved,
    ]);
    const opening = BigInt(past.paid) + BigInt(past.reserved);
    if (opening === 0n) return;

    await queryRunner.query(
      `INSERT INTO "reward_account_entries" ("kind", "amountPaise", "balanceAfterPaise", "sourceId", "note", "createdAt")
       SELECT 'opening', $1::bigint, $1::bigint, 'opening',
              'Covers the rewards given before this account existed',
              COALESCE((SELECT min("createdAt") AT TIME ZONE 'UTC' FROM "transactions" WHERE "provider" = 'REWARD'), now())`,
      [String(opening)],
    );
    await queryRunner.query(
      `INSERT INTO "reward_account_entries"
              ("kind", "amountPaise", "balanceAfterPaise", "sourceId", "userId", "transactionId", "createdAt")
       SELECT CASE WHEN "idempotencyKey" LIKE 'scratch:%' THEN 'scratch_card' ELSE 'invite' END, -amount,
              $1::bigint - sum(amount) OVER (ORDER BY "createdAt", id),
              split_part("idempotencyKey", ':', 2), "userId", id, "createdAt" AT TIME ZONE 'UTC'
         FROM "transactions" WHERE "provider" = 'REWARD'
        ORDER BY "createdAt", id`,
      [String(opening)],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = await queryRunner.query(
      `SELECT count(*)::int AS n FROM "reward_account_entries" WHERE "kind" IN ('funding', 'withdrawal')`,
    );
    // Rewards alone can be copied in again from the wallet transactions; money that staff moved can't.
    if (n > 0) throw new Error(`Can't undo: money was added to or taken from the rewards account (${n} entries).`);

    await queryRunner.query(`DROP INDEX "public"."UQ_cms_owner_alerts_once"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_owner_alerts_once" ON "cms_owner_alerts" ("kind", "entityId") WHERE kind = 'bank_check.overdue'`,
    );
    await queryRunner.query(`ALTER TABLE "daily_bank_checks" DROP COLUMN "rewardAccountPaise"`);
    await queryRunner.query(`ALTER TABLE "daily_money_snapshots" DROP COLUMN "rewardAccountPaise"`);
    await queryRunner.query(`DROP TABLE "reward_account_entries"`);
    await queryRunner.query(`DROP FUNCTION "reward_account_entries_insert_only"()`);
    await queryRunner.query(`DROP TABLE "reward_account"`);
  }
}
