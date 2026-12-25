import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Back office BO2.2 (docs/plan-cms-back-office-lean.md, D6): one frozen row of money figures per IST day.
 * New table only; no existing data changes.
 */
export class DailyMoneySnapshots1798500000000 implements MigrationInterface {
  name = 'DailyMoneySnapshots1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "daily_money_snapshots" ("date" date NOT NULL, "owedToUsersPaise" bigint, "heldPaise" bigint, "owedCapturedAt" TIMESTAMP WITH TIME ZONE, "topupCount" integer NOT NULL, "topupSuccessCount" integer NOT NULL, "topupFailedCount" integer NOT NULL, "topupRefundedCount" integer NOT NULL, "topupPendingCount" integer NOT NULL, "topupSuccessPaise" bigint NOT NULL, "rechargeCount" integer NOT NULL, "rechargeSuccessCount" integer NOT NULL, "rechargeFailedCount" integer NOT NULL, "rechargePendingCount" integer NOT NULL, "rechargeSuccessPaise" bigint NOT NULL, "flaggedTopupCount" integer NOT NULL, "newUsers" integer NOT NULL, "activeUsers" integer NOT NULL, "byGateway" jsonb NOT NULL DEFAULT '[]', "byOperator" jsonb NOT NULL DEFAULT '[]', "capturedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "capturedBy" character varying(64) NOT NULL, "rebuiltAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_6a161e2993c64db536fc911bafa" PRIMARY KEY ("date"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "daily_money_snapshots"`);
  }
}
