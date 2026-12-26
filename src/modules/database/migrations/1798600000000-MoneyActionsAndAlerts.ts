import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Back office BO3 (docs/plan-cms-back-office-lean.md): owner alerts, two-person money-action requests, and the
 * reviewed mark on flagged top-ups. New tables and nullable columns only; no existing data changes.
 */
export class MoneyActionsAndAlerts1798600000000 implements MigrationInterface {
  name = 'MoneyActionsAndAlerts1798600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cms_money_actions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "kind" character varying(32) NOT NULL, "targetType" character varying(32) NOT NULL, "targetId" character varying(128) NOT NULL, "amountPaise" bigint NOT NULL, "reason" character varying(1000) NOT NULL, "ticketRef" character varying(64), "payload" jsonb NOT NULL DEFAULT '{}', "requestKey" character varying(64) NOT NULL, "makerId" uuid NOT NULL, "makerEmail" character varying(255) NOT NULL, "checkerId" uuid, "checkerEmail" character varying(255), "status" character varying(24) NOT NULL DEFAULT 'pending_approval', "decisionNote" character varying(500), "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "decidedAt" TIMESTAMP WITH TIME ZONE, "result" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ef70c736d191c3766603c7bac8c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cms_money_actions_status_created" ON "cms_money_actions" ("status", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_money_actions_open_target" ON "cms_money_actions" ("targetType", "targetId") WHERE status = 'pending_approval'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_money_actions_request" ON "cms_money_actions" ("makerId", "requestKey") `,
    );
    await queryRunner.query(
      `CREATE TABLE "cms_owner_alerts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "kind" character varying(48) NOT NULL, "severity" character varying(16) NOT NULL DEFAULT 'info', "entityType" character varying(48) NOT NULL, "entityId" character varying(128) NOT NULL, "summary" character varying(500) NOT NULL, "actorId" uuid, "actorEmail" character varying(255), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "seenAt" TIMESTAMP WITH TIME ZONE, "seenBy" uuid, CONSTRAINT "PK_6fea812e56524c334219603dbc5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cms_owner_alerts_unseen" ON "cms_owner_alerts" ("createdAt") WHERE "seenAt" IS NULL`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cms_owner_alerts_created" ON "cms_owner_alerts" ("createdAt") `);
    await queryRunner.query(`ALTER TABLE "wallet_topups" ADD "reviewedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" ADD "reviewedBy" uuid`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" ADD "reviewNote" character varying(500)`);
    await queryRunner.query(
      `CREATE INDEX "IDX_wallet_topups_review_open" ON "wallet_topups" ("createdAt") WHERE "reviewReason" IS NOT NULL AND "reviewedAt" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_topups_review_open"`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" DROP COLUMN "reviewNote"`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" DROP COLUMN "reviewedBy"`);
    await queryRunner.query(`ALTER TABLE "wallet_topups" DROP COLUMN "reviewedAt"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_cms_owner_alerts_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_cms_owner_alerts_unseen"`);
    await queryRunner.query(`DROP TABLE "cms_owner_alerts"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_cms_money_actions_request"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_cms_money_actions_open_target"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_cms_money_actions_status_created"`);
    await queryRunner.query(`DROP TABLE "cms_money_actions"`);
  }
}
