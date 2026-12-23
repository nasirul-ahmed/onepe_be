import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M5: adds the simulated 'demo' gateway to the two enums typed by PaymentGateway.
 *
 * Postgres 12+ allows ADD VALUE inside the migration transaction; the new value just cannot be used in that
 * same transaction, and nothing here uses it.
 */
export class AddDemoPaymentGateway1797984000000 implements MigrationInterface {
  name = 'AddDemoPaymentGateway1797984000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."wallet_topups_gateway_enum" ADD VALUE IF NOT EXISTS 'demo'`);
    await queryRunner.query(`ALTER TYPE "public"."payment_gateways_name_enum" ADD VALUE IF NOT EXISTS 'demo'`);
  }

  /**
   * Postgres cannot drop an enum value, so each type is rebuilt without it. Refuses while any row still uses
   * 'demo': top-ups are money records and a rollback must never delete or rewrite them.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(
      `SELECT (SELECT count(*) FROM "wallet_topups" WHERE "gateway" = 'demo')
            + (SELECT count(*) FROM "payment_gateways" WHERE "name" = 'demo') AS count`,
    );
    if (Number(count) > 0) {
      throw new Error(
        `Cannot revert AddDemoPaymentGateway: ${count} row(s) still use gateway 'demo'. Resolve them deliberately first.`,
      );
    }

    for (const { table, column, type } of [
      { table: 'wallet_topups', column: 'gateway', type: 'wallet_topups_gateway_enum' },
      { table: 'payment_gateways', column: 'name', type: 'payment_gateways_name_enum' },
    ]) {
      await queryRunner.query(`ALTER TYPE "public"."${type}" RENAME TO "${type}_old"`);
      await queryRunner.query(`CREATE TYPE "public"."${type}" AS ENUM('razorpay', 'cashfree')`);
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE "public"."${type}" USING "${column}"::text::"public"."${type}"`,
      );
      await queryRunner.query(`DROP TYPE "public"."${type}_old"`);
    }
  }
}
