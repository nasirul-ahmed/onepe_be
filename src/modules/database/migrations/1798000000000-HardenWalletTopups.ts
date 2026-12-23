import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M10:
 * - One top-up per gateway order id, so a webhook can never match two rows (NULLs stay allowed: the row is now
 *   inserted before the gateway order exists).
 * - `reviewReason`: why a top-up needs a person (paid amount differs from the order, refund of a credited top-up,
 *   gateway order creation failed). Null when nothing is wrong.
 */
export class HardenWalletTopups1798000000000 implements MigrationInterface {
  name = 'HardenWalletTopups1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicates = await queryRunner.query(
      `SELECT "gatewayOrderId", count(*)::int AS count FROM "wallet_topups"
        WHERE "gatewayOrderId" IS NOT NULL GROUP BY "gatewayOrderId" HAVING count(*) > 1 LIMIT 5`,
    );
    if (duplicates.length > 0) {
      // Money records: never pick a winner automatically. Resolve them deliberately, then rerun.
      throw new Error(
        `Cannot add the unique gatewayOrderId index: duplicate top-ups exist (first: ${JSON.stringify(duplicates)}).`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wallet_topups_gateway_order_id" ON "wallet_topups" ("gatewayOrderId")`,
    );
    await queryRunner.query(`ALTER TABLE "wallet_topups" ADD "reviewReason" character varying(255)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "wallet_topups" DROP COLUMN "reviewReason"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_wallet_topups_gateway_order_id"`);
  }
}
