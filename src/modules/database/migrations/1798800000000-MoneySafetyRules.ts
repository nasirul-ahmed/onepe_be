import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Money-safety rules enforced by Postgres itself (docs/m14-launch-safety.md).
 *
 * - M12.4: a wallet can never hold a negative balance, or more held money than it has.
 * - M11.2: one recharge order and one top-up per client request key and user.
 * - M12.15: an explicit "needs review" time for parked recharges, instead of reading it from the retry count.
 * - M12.17: `service_orders.userId` becomes a uuid with a foreign key, like every other table.
 * - M11.9: price-change alerts for staff (the plan columns are in PlanAvailability1705000000000).
 *
 * It checks existing rows first and stops, changing nothing, if any would break a rule: bad money data needs a person.
 */
export class MoneySafetyRules1798800000000 implements MigrationInterface {
  name = 'MoneySafetyRules1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.assertNone(
      queryRunner,
      `SELECT count(*)::int AS n FROM wallets WHERE balance < 0 OR "heldBalance" < 0 OR "heldBalance" > balance`,
      'wallets have a negative balance, or more held than they have',
    );
    await this.assertNone(
      queryRunner,
      `SELECT count(*)::int AS n FROM service_orders o LEFT JOIN users u ON u.id::text = o."userId" WHERE u.id IS NULL`,
      'service_orders rows have no matching user',
    );

    await queryRunner.query(
      `ALTER TABLE "wallets" ADD CONSTRAINT "CHK_wallets_balance_not_negative" CHECK (balance >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallets" ADD CONSTRAINT "CHK_wallets_held_within_balance" CHECK ("heldBalance" >= 0 AND "heldBalance" <= balance)`,
    );

    // TypeORM drops and recreates the indexes on a column whose type changes; Postgres rebuilds them itself.
    await queryRunner.query(`ALTER TABLE "service_orders" ALTER COLUMN "userId" TYPE uuid USING "userId"::uuid`);
    await queryRunner.query(
      `ALTER TABLE "service_orders" ADD CONSTRAINT "FK_service_orders_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "service_orders" ADD "clientRequestId" uuid`);
    await queryRunner.query(`ALTER TABLE "service_orders" ADD "needsReviewAt" TIMESTAMP WITH TIME ZONE`);
    // 3 is the retry ceiling that marked an order as parked until now.
    await queryRunner.query(
      `UPDATE "service_orders" SET "needsReviewAt" = now() WHERE "retryCount" >= 3 AND status IN ('INITIATED', 'PROCESSING', 'PENDING')`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_service_orders_user_client_request" ON "service_orders" ("userId", "clientRequestId") WHERE "clientRequestId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_service_orders_status_next_retry" ON "service_orders" ("status", "nextRetryAt")`,
    );

    await queryRunner.query(`ALTER TABLE "wallet_topups" ADD "clientRequestId" uuid`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" ADD "checkoutSession" jsonb`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wallet_topups_user_client_request" ON "wallet_topups" ("userId", "clientRequestId") WHERE "clientRequestId" IS NOT NULL`,
    );

    await queryRunner.query(
      `CREATE TABLE "plan_price_alerts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "planId" uuid NOT NULL, "operatorId" character varying(64) NOT NULL, "circleId" character varying(64) NOT NULL, "planName" character varying(255), "shownPaise" bigint NOT NULL, "currentPaise" bigint NOT NULL, "refusedCount" integer NOT NULL DEFAULT '1', "lastUserId" uuid NOT NULL, "firstSeenAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lastSeenAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "reviewedAt" TIMESTAMP WITH TIME ZONE, "reviewedBy" uuid, "reviewedByEmail" character varying(255), "reviewNote" character varying(500), CONSTRAINT "PK_plan_price_alerts" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_plan_price_alerts_open" ON "plan_price_alerts" ("planId", "currentPaise") WHERE "reviewedAt" IS NULL`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_plan_price_alerts_last_seen" ON "plan_price_alerts" ("lastSeenAt")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "plan_price_alerts"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_wallet_topups_user_client_request"`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" DROP COLUMN "checkoutSession"`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" DROP COLUMN "clientRequestId"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_service_orders_status_next_retry"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_service_orders_user_client_request"`);
    await queryRunner.query(`ALTER TABLE "service_orders" DROP COLUMN "needsReviewAt"`);
    await queryRunner.query(`ALTER TABLE "service_orders" DROP COLUMN "clientRequestId"`);
    await queryRunner.query(`ALTER TABLE "service_orders" DROP CONSTRAINT "FK_service_orders_user"`);
    await queryRunner.query(
      `ALTER TABLE "service_orders" ALTER COLUMN "userId" TYPE character varying USING "userId"::text`,
    );
    await queryRunner.query(`ALTER TABLE "wallets" DROP CONSTRAINT "CHK_wallets_held_within_balance"`);
    await queryRunner.query(`ALTER TABLE "wallets" DROP CONSTRAINT "CHK_wallets_balance_not_negative"`);
  }

  private async assertNone(queryRunner: QueryRunner, countSql: string, problem: string): Promise<void> {
    const [{ n }] = await queryRunner.query(countSql);
    if (n > 0)
      throw new Error(`Migration stopped, nothing changed: ${n} ${problem}. Fix them by hand, then run it again.`);
  }
}
