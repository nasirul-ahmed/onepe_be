import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1777822023783 implements MigrationInterface {
    name = 'Init1777822023783'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "search_items" ("id" character varying NOT NULL, "title" character varying NOT NULL, "type" character varying NOT NULL, "keywords" text array NOT NULL, "category" character varying NOT NULL, "priority" integer NOT NULL DEFAULT '0', "route" character varying NOT NULL, CONSTRAINT "PK_87fb4c56d3397ea7df2f496e4cc" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "type"`);
        await queryRunner.query(`DROP TYPE "public"."app_banners_type_enum"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "styles"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "events"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "startDate"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "endDate"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "impressions"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "clicks"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "ctr"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "createdAt"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "updatedAt"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "createdBy"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "updatedBy"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "name"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "imageUrl"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "videoUrl"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "header"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "body"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "middleText"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "ctaText"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "ctaUrl"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "backgroundColor"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "textColor"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "fontFamily"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "fontSize"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "fontWeight"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "borderRadius"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "borderColor"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "borderWidth"`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "component" character varying NOT NULL`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "version" integer NOT NULL DEFAULT '1'`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "stats" jsonb NOT NULL DEFAULT '{"impressions":0,"clicks":0,"ctr":0}'`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "data" jsonb NOT NULL DEFAULT '{}'`);
        await queryRunner.query(`CREATE INDEX "IDX_d18fec208a197dce00ca328df5" ON "app_banners" ("position", "isActive", "priority") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_d18fec208a197dce00ca328df5"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "data"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "stats"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "version"`);
        await queryRunner.query(`ALTER TABLE "app_banners" DROP COLUMN "component"`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "borderWidth" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "borderColor" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "borderRadius" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "fontWeight" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "fontSize" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "fontFamily" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "textColor" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "backgroundColor" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "ctaUrl" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "ctaText" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "middleText" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "body" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "header" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "videoUrl" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "imageUrl" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "name" character varying NOT NULL`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "updatedBy" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "createdBy" character varying`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "updatedAt" TIMESTAMP NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "createdAt" TIMESTAMP NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "ctr" numeric(5,2) NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "clicks" integer NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "impressions" integer NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "endDate" TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "startDate" TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "events" json`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "styles" json`);
        await queryRunner.query(`CREATE TYPE "public"."app_banners_type_enum" AS ENUM('image', 'text', 'mixed', 'video')`);
        await queryRunner.query(`ALTER TABLE "app_banners" ADD "type" "public"."app_banners_type_enum" NOT NULL DEFAULT 'mixed'`);
        await queryRunner.query(`DROP TABLE "search_items"`);
    }

}
