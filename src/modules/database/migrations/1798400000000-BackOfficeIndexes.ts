import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Back office BO1 (docs/plan-cms-back-office-lean.md): indexes for date-ordered lists, per-customer history, status
 * filters and lookup by gateway payment id. Indexes only; no data changes. Tables are small today; on a large table
 * build them with CREATE INDEX CONCURRENTLY by hand before deploying (it can't run inside a migration transaction).
 */
export class BackOfficeIndexes1798400000000 implements MigrationInterface {
  name = 'BackOfficeIndexes1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE INDEX "IDX_users_created" ON "users" ("createdAt")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_service_orders_status_created" ON "service_orders" ("status", "createdAt")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_service_orders_created" ON "service_orders" ("createdAt")`);
    await queryRunner.query(`CREATE INDEX "IDX_wallet_ledger_created" ON "wallet_ledger" ("createdAt")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_wallet_topups_gateway_payment_id" ON "wallet_topups" ("gatewayPaymentId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wallet_topups_status_created" ON "wallet_topups" ("status", "createdAt")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_wallet_topups_user_created" ON "wallet_topups" ("userId", "createdAt")`);
    await queryRunner.query(`CREATE INDEX "IDX_wallet_topups_created" ON "wallet_topups" ("createdAt")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_topups_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_topups_user_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_topups_status_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_topups_gateway_payment_id"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_ledger_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_service_orders_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_service_orders_status_created"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_users_created"`);
  }
}
