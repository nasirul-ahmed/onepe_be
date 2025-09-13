import { MigrationInterface, QueryRunner } from "typeorm";

export class AddCMSUser1757238627518 implements MigrationInterface {
    name = 'AddCMSUser1757238627518'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."cms_users_role_enum" AS ENUM('super_admin', 'admin', 'editor', 'viewer')`);
        await queryRunner.query(`CREATE TYPE "public"."cms_users_status_enum" AS ENUM('active', 'inactive', 'suspended')`);
        await queryRunner.query(`CREATE TYPE "public"."cms_users_authmethod_enum" AS ENUM('email')`);
        await queryRunner.query(`CREATE TABLE "cms_users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "firstName" character varying NOT NULL, "lastName" character varying NOT NULL, "email" character varying NOT NULL, "password" character varying NOT NULL, "role" "public"."cms_users_role_enum" NOT NULL DEFAULT 'admin', "status" "public"."cms_users_status_enum" NOT NULL DEFAULT 'active', "authMethod" "public"."cms_users_authmethod_enum" NOT NULL DEFAULT 'email', "emailVerified" boolean NOT NULL DEFAULT true, "lastLogin" TIMESTAMP, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_0c0ae0d8e70c2208986be95000f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_729307aa222904c8019e2063e2" ON "cms_users" ("email") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_729307aa222904c8019e2063e2"`);
        await queryRunner.query(`DROP TABLE "cms_users"`);
        await queryRunner.query(`DROP TYPE "public"."cms_users_authmethod_enum"`);
        await queryRunner.query(`DROP TYPE "public"."cms_users_status_enum"`);
        await queryRunner.query(`DROP TYPE "public"."cms_users_role_enum"`);
    }

}
