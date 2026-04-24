import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1777008426518 implements MigrationInterface {
    name = 'Init1777008426518'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "wallets" DROP CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97"`);
        await queryRunner.query(`ALTER TABLE "wallets" ALTER COLUMN "userId" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "wallets" DROP COLUMN "balance"`);
        await queryRunner.query(`ALTER TABLE "wallets" ADD "balance" bigint NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "wallets" DROP COLUMN "heldBalance"`);
        await queryRunner.query(`ALTER TABLE "wallets" ADD "heldBalance" bigint NOT NULL DEFAULT '0'`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_2ecdb33f23e9a6fc392025c0b9" ON "wallets" ("userId") `);
        await queryRunner.query(`ALTER TABLE "wallets" ADD CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "wallets" DROP CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2ecdb33f23e9a6fc392025c0b9"`);
        await queryRunner.query(`ALTER TABLE "wallets" DROP COLUMN "heldBalance"`);
        await queryRunner.query(`ALTER TABLE "wallets" ADD "heldBalance" numeric(15,2) NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "wallets" DROP COLUMN "balance"`);
        await queryRunner.query(`ALTER TABLE "wallets" ADD "balance" numeric(15,2) NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "wallets" ALTER COLUMN "userId" DROP NOT NULL`);
        await queryRunner.query(`ALTER TABLE "wallets" ADD CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

}
