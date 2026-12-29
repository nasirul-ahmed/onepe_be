import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Safer reward rules (docs/plan-company-rewards-account.md, RW2): invites wait for the friend's first payment, cards
 * expire, one prize per reward type, a yearly limit per user, and one reward per phone. Stop the servers first.
 */
export class RewardRules1799200000000 implements MigrationInterface {
  name = 'RewardRules1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.addInviteStatus(queryRunner);
    await this.addCardExpiry(queryRunner);
    await this.keepOnePrize(queryRunner);
    await this.addPhones(queryRunner);

    await queryRunner.query(`ALTER TABLE "reward_account" ADD "yearlyLimitPaise" bigint NOT NULL DEFAULT '200000'`);
    await queryRunner.query(
      `ALTER TABLE "reward_account" ADD CONSTRAINT "CHK_reward_account_yearly_limit" CHECK ("yearlyLimitPaise" >= 0)`,
    );
    await this.setDailyAlerts(queryRunner, `'bank_check.overdue', 'reward_account.low', 'reward_account.mismatch'`);
  }

  private async addInviteStatus(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "referrals"
         ADD "status" character varying(12) NOT NULL DEFAULT 'waiting',
         ADD "offeredPaise" integer NOT NULL DEFAULT '0',
         ADD "minPaymentPaise" integer NOT NULL DEFAULT '0',
         ADD "expiresAt" TIMESTAMP WITH TIME ZONE,
         ADD "earnedAt" TIMESTAMP WITH TIME ZONE,
         ADD "sourceId" character varying(64),
         ADD "closedAt" TIMESTAMP WITH TIME ZONE,
         ADD "closedReason" character varying(16),
         ADD "note" character varying(500)`,
    );
    // Invites used so far were settled when the friend joined. They stay as they are.
    await queryRunner.query(
      `UPDATE "referrals"
          SET "status" = CASE WHEN "rewardPaise" > 0 THEN 'paid' ELSE 'not_paid' END,
              "closedReason" = CASE WHEN "rewardPaise" > 0 THEN NULL ELSE 'earlier_rules' END,
              "earnedAt" = CASE WHEN "rewardPaise" > 0 THEN "createdAt" END,
              "offeredPaise" = "rewardPaise", "expiresAt" = "createdAt" + interval '28 days', "closedAt" = "createdAt"`,
    );
    await queryRunner.query(`ALTER TABLE "referrals" ALTER COLUMN "expiresAt" SET NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "referrals" ADD CONSTRAINT "CHK_referrals_status" CHECK ("status" IN ('waiting', 'earned', 'paid', 'not_paid', 'expired', 'refused'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "referrals" ADD CONSTRAINT "CHK_referrals_paid" CHECK (("status" = 'paid') = ("rewardPaise" > 0))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_referrals_open" ON "referrals" ("status", "earnedAt") WHERE "status" IN ('waiting', 'earned')`,
    );
    await queryRunner.query(`UPDATE "reward_campaigns" SET "minAmountPaise" = 10000 WHERE "trigger" = 'INVITE'`);
  }

  private async addCardExpiry(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "scratch_cards"
         ADD "expiresAt" TIMESTAMP WITH TIME ZONE,
         ADD "closedAt" TIMESTAMP WITH TIME ZONE,
         ADD "closedReason" character varying(8),
         ADD "note" character varying(500)`,
    );
    // Cards from before the rule get the full time from now.
    await queryRunner.query(`UPDATE "scratch_cards" SET "expiresAt" = now() + interval '45 days'`);
    await queryRunner.query(`ALTER TABLE "scratch_cards" ALTER COLUMN "expiresAt" SET NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "scratch_cards" ADD CONSTRAINT "CHK_scratch_cards_closed" CHECK ("scratchedAt" IS NULL OR "closedAt" IS NULL)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_scratch_cards_unopened" ON "scratch_cards" ("expiresAt") WHERE "scratchedAt" IS NULL AND "closedAt" IS NULL`,
    );
  }

  /** ₹5 for everyone (decision R1). A reward type whose prizes were all off stays off. */
  private async keepOnePrize(queryRunner: QueryRunner): Promise<void> {
    const triggers: { trigger: string }[] = await queryRunner.query(
      `SELECT DISTINCT "trigger" FROM "reward_prizes" WHERE "isActive"`,
    );
    await queryRunner.query(`UPDATE "reward_prizes" SET "isActive" = false, "updatedAt" = now() WHERE "isActive"`);
    for (const { trigger } of triggers) {
      const [known] = await queryRunner.query(
        `SELECT id FROM "reward_prizes"
          WHERE "trigger" = $1 AND "kind" = 'cash' AND "amountPaise" = 500 AND "maxCards" IS NULL AND "validUntil" IS NULL
          ORDER BY "createdAt", id LIMIT 1`,
        [trigger],
      );
      if (known) {
        await queryRunner.query(`UPDATE "reward_prizes" SET "isActive" = true WHERE id = $1`, [known.id]);
      } else {
        await queryRunner.query(
          `INSERT INTO "reward_prizes" ("trigger", "kind", "amountPaise", "title") VALUES ($1, 'cash', 500, '₹5 cashback')`,
          [trigger],
        );
      }
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_reward_prizes_one_active" ON "reward_prizes" ("trigger") WHERE "isActive"`,
    );
  }

  private async addPhones(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE INDEX "IDX_user_sessions_user" ON "user_sessions" ("userId")`);
    await queryRunner.query(
      `CREATE TABLE "reward_devices" ("deviceId" character varying(128) NOT NULL, "trigger" character varying(32) NOT NULL, "userId" uuid NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_reward_devices" PRIMARY KEY ("deviceId", "trigger"), CONSTRAINT "FK_reward_devices_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    // Phones that already earned count too.
    await queryRunner.query(
      `INSERT INTO "reward_devices" ("deviceId", "trigger", "userId")
       SELECT DISTINCT ON (s."deviceId", past."trigger") s."deviceId", past."trigger", past."userId"
         FROM (SELECT "userId", "trigger", "createdAt" FROM "scratch_cards"
               UNION ALL
               SELECT "inviteeId", 'INVITE', "createdAt" FROM "referrals" WHERE "status" = 'paid') past
         JOIN "user_sessions" s ON s."userId" = past."userId"
        WHERE s."platform" IN ('android', 'ios') AND s."deviceId" IS NOT NULL
        ORDER BY s."deviceId", past."trigger", past."createdAt"`,
    );
  }

  private async setDailyAlerts(queryRunner: QueryRunner, kinds: string): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_cms_owner_alerts_once"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_owner_alerts_once" ON "cms_owner_alerts" ("kind", "entityId") WHERE kind IN (${kinds})`,
    );
  }

  /** The prizes that were switched off stay off. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = await queryRunner.query(
      `SELECT (SELECT count(*) FROM "referrals"
                WHERE "status" NOT IN ('paid', 'not_paid') OR "sourceId" IS NOT NULL)::int
            + (SELECT count(*) FROM "scratch_cards" WHERE "closedAt" IS NOT NULL)::int AS n`,
    );
    // The older code would pay a waiting invite never, and a closed card although its money went back.
    if (n > 0) throw new Error(`Can't undo: ${n} invites or cards already follow the new rules.`);

    await this.setDailyAlerts(queryRunner, `'bank_check.overdue', 'reward_account.low'`);
    await queryRunner.query(`ALTER TABLE "reward_account" DROP CONSTRAINT "CHK_reward_account_yearly_limit"`);
    await queryRunner.query(`ALTER TABLE "reward_account" DROP COLUMN "yearlyLimitPaise"`);
    await queryRunner.query(`DROP TABLE "reward_devices"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_user_sessions_user"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_reward_prizes_one_active"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_scratch_cards_unopened"`);
    await queryRunner.query(`ALTER TABLE "scratch_cards" DROP CONSTRAINT "CHK_scratch_cards_closed"`);
    await queryRunner.query(
      `ALTER TABLE "scratch_cards" DROP COLUMN "note", DROP COLUMN "closedReason", DROP COLUMN "closedAt", DROP COLUMN "expiresAt"`,
    );
    await queryRunner.query(`UPDATE "reward_campaigns" SET "minAmountPaise" = 0 WHERE "trigger" = 'INVITE'`);
    await queryRunner.query(`DROP INDEX "public"."IDX_referrals_open"`);
    await queryRunner.query(`ALTER TABLE "referrals" DROP CONSTRAINT "CHK_referrals_paid"`);
    await queryRunner.query(`ALTER TABLE "referrals" DROP CONSTRAINT "CHK_referrals_status"`);
    await queryRunner.query(
      `ALTER TABLE "referrals" DROP COLUMN "note", DROP COLUMN "closedReason", DROP COLUMN "closedAt", DROP COLUMN "sourceId", DROP COLUMN "earnedAt", DROP COLUMN "expiresAt", DROP COLUMN "minPaymentPaise", DROP COLUMN "offeredPaise", DROP COLUMN "status"`,
    );
  }
}
