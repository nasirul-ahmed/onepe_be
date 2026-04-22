import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletLedgerTable1771789422000 implements MigrationInterface {
  name = 'AddWalletLedgerTable1771789422000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create LedgerEntryType enum
    await queryRunner.query(
      `CREATE TYPE "public"."wallet_ledger_type_enum" AS ENUM('reserve', 'confirm', 'release', 'credit', 'adjustment')`,
    );

    // Create wallet_ledger table
    await queryRunner.query(`
      CREATE TABLE "wallet_ledger" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "walletId" uuid NOT NULL,
        "amount" numeric(15,2) NOT NULL,
        "type" "public"."wallet_ledger_type_enum" NOT NULL,
        "balanceAfter" numeric(15,2) NOT NULL,
        "referenceId" character varying NOT NULL,
        "idempotencyKey" character varying,
        "metadata" jsonb,
        "notes" character varying,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_wallet_ledger_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_wallet_ledger_walletId" FOREIGN KEY ("walletId") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    // Create indexes for performance
    await queryRunner.query(
      `CREATE INDEX "IDX_wallet_ledger_walletId_createdAt" ON "wallet_ledger" ("walletId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wallet_ledger_referenceId" ON "wallet_ledger" ("referenceId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wallet_ledger_idempotencyKey" ON "wallet_ledger" ("idempotencyKey")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop indexes
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_ledger_idempotencyKey"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_ledger_referenceId"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_wallet_ledger_walletId_createdAt"`);

    // Drop table
    await queryRunner.query(`DROP TABLE "wallet_ledger"`);

    // Drop enum
    await queryRunner.query(`DROP TYPE "public"."wallet_ledger_type_enum"`);
  }
}
