import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase C: gateway and recharge-provider settings edited from the CMS. Credentials stay in env.
 * Adds nothing that changes behaviour on its own: both tables are filled from today's env and adapters on first boot
 * (PaymentGatewaySettingsService / RechargeProviderSettingsService), so a deploy keeps the current gateway and provider.
 */
export class PaymentProviderConfig1798300000000 implements MigrationInterface {
  name = 'PaymentProviderConfig1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "recharge_providers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(32) NOT NULL, "displayName" character varying(64) NOT NULL DEFAULT '', "isActive" boolean NOT NULL DEFAULT true, "priority" integer NOT NULL DEFAULT '100', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_recharge_providers_code" UNIQUE ("code"), CONSTRAINT "PK_recharge_providers" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`ALTER TABLE "payment_gateways" ADD "isDefault" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(
      `ALTER TABLE "payment_gateways" ADD "displayName" character varying(64) NOT NULL DEFAULT ''`,
    );
    await queryRunner.query(`ALTER TABLE "payment_gateways" ADD "sortOrder" integer NOT NULL DEFAULT '0'`);
    await queryRunner.query(`ALTER TABLE "payment_gateways" ALTER COLUMN "config" SET DEFAULT '{}'`);
    // At most one default gateway, enforced by the database rather than only by code.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_payment_gateways_single_default" ON "payment_gateways" ("isDefault") WHERE "isDefault"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_payment_gateways_single_default"`);
    await queryRunner.query(`ALTER TABLE "payment_gateways" ALTER COLUMN "config" DROP DEFAULT`);
    await queryRunner.query(`ALTER TABLE "payment_gateways" DROP COLUMN "sortOrder"`);
    await queryRunner.query(`ALTER TABLE "payment_gateways" DROP COLUMN "displayName"`);
    await queryRunner.query(`ALTER TABLE "payment_gateways" DROP COLUMN "isDefault"`);
    await queryRunner.query(`DROP TABLE "recharge_providers"`);
  }
}
