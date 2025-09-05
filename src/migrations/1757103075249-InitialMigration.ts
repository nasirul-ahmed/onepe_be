import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialMigration1757103075249 implements MigrationInterface {
  name = 'InitialMigration1757103075249';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."app_banners_type_enum" AS ENUM('image', 'text', 'mixed', 'video')`);
    await queryRunner.query(`CREATE TYPE "public"."app_banners_position_enum" AS ENUM('top', 'popup')`);
    await queryRunner.query(
      `CREATE TABLE "app_banners" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "type" "public"."app_banners_type_enum" NOT NULL DEFAULT 'mixed', "position" "public"."app_banners_position_enum" NOT NULL DEFAULT 'top', "imageUrl" character varying, "videoUrl" character varying, "header" character varying, "body" character varying, "middleText" character varying, "ctaText" character varying, "ctaUrl" character varying, "backgroundColor" character varying, "textColor" character varying, "fontFamily" character varying, "fontSize" character varying, "fontWeight" character varying, "borderRadius" character varying, "borderColor" character varying, "borderWidth" character varying, "styles" json, "events" json, "isActive" boolean NOT NULL DEFAULT true, "priority" integer NOT NULL DEFAULT '0', "startDate" TIMESTAMP, "endDate" TIMESTAMP, "impressions" integer NOT NULL DEFAULT '0', "clicks" integer NOT NULL DEFAULT '0', "ctr" numeric(5,2) NOT NULL DEFAULT '0', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "createdBy" character varying, "updatedBy" character varying, CONSTRAINT "PK_b41233344f16d963658078941b5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "operators" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "code" character varying, "logoUrl" character varying, "isActive" boolean NOT NULL DEFAULT true, "metadata" json, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_91c57c457bf3d85869ba86c20d1" UNIQUE ("name"), CONSTRAINT "PK_3d02b3692836893720335a79d1b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE TYPE "public"."plans_type_enum" AS ENUM('prepaid', 'postpaid', 'dongle')`);
    await queryRunner.query(
      `CREATE TYPE "public"."plans_category_enum" AS ENUM('popular', 'data', 'topup', 'special', 'full_talktime', 'sms', 'roaming')`,
    );
    await queryRunner.query(
      `CREATE TABLE "plans" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "amount" numeric(10,2) NOT NULL, "description" character varying NOT NULL, "validity" character varying, "benefits" json, "type" "public"."plans_type_enum" NOT NULL DEFAULT 'prepaid', "category" "public"."plans_category_enum" NOT NULL DEFAULT 'topup', "isActive" boolean NOT NULL DEFAULT true, "popularity" integer NOT NULL DEFAULT '0', "metadata" json, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "createdBy" character varying, "updatedBy" character varying, "operatorId" uuid, "circleId" uuid, CONSTRAINT "PK_3720521a81c7c24fe9b7202ba61" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_467ae833bdad1478594b6817eb" ON "plans" ("isActive", "category") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_776b37ecc35b39cb1d5a95e212" ON "plans" ("operatorId", "circleId", "validity") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_66308d8117ca859195260013dc" ON "plans" ("operatorId", "circleId", "amount") `,
    );
    await queryRunner.query(
      `CREATE TABLE "circles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "code" character varying, "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_f16cfde5b5462eb9db9dd99410a" UNIQUE ("name"), CONSTRAINT "PK_8348b53fdd4f7b6c0b3a6a2f61f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "plans" ADD CONSTRAINT "FK_3873cfd7fa58e45289c1b8a73be" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "plans" ADD CONSTRAINT "FK_d2a9c6d91943c91b3b35ed57537" FOREIGN KEY ("circleId") REFERENCES "circles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "plans" DROP CONSTRAINT "FK_d2a9c6d91943c91b3b35ed57537"`);
    await queryRunner.query(`ALTER TABLE "plans" DROP CONSTRAINT "FK_3873cfd7fa58e45289c1b8a73be"`);
    await queryRunner.query(`DROP TABLE "circles"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_66308d8117ca859195260013dc"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_776b37ecc35b39cb1d5a95e212"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_467ae833bdad1478594b6817eb"`);
    await queryRunner.query(`DROP TABLE "plans"`);
    await queryRunner.query(`DROP TYPE "public"."plans_category_enum"`);
    await queryRunner.query(`DROP TYPE "public"."plans_type_enum"`);
    await queryRunner.query(`DROP TABLE "operators"`);
    await queryRunner.query(`DROP TABLE "app_banners"`);
    await queryRunner.query(`DROP TYPE "public"."app_banners_position_enum"`);
    await queryRunner.query(`DROP TYPE "public"."app_banners_type_enum"`);
  }
}
