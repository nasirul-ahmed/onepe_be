import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Back office BO4 (docs/plan-cms-back-office-lean.md): the daily bank check table, and a partial unique index so the
 * hourly "day not bank-checked" reminder is raised once per day across instances. New table and index only; the index
 * covers a kind no existing row has, so it builds on any database.
 */
export class BankChecks1798700000000 implements MigrationInterface {
  name = 'BankChecks1798700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "daily_bank_checks" ("date" date NOT NULL, "bankClosingPaise" bigint NOT NULL, "owedToUsersPaise" bigint NOT NULL, "unsettledEstimatePaise" bigint NOT NULL, "gapPaise" bigint NOT NULL, "tolerancePaise" bigint NOT NULL, "status" character varying(16) NOT NULL, "note" character varying(500), "explanation" character varying(1000), "enteredBy" uuid NOT NULL, "enteredByEmail" character varying(255) NOT NULL, "checkedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "correctedAt" TIMESTAMP WITH TIME ZONE, "correctedByEmail" character varying(255), CONSTRAINT "PK_d4c2cc9827540aaef1cc378306f" PRIMARY KEY ("date"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_owner_alerts_once" ON "cms_owner_alerts" ("kind", "entityId") WHERE kind = 'bank_check.overdue'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_cms_owner_alerts_once"`);
    await queryRunner.query(`DROP TABLE "daily_bank_checks"`);
  }
}
