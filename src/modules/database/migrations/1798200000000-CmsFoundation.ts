import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase B, CMS foundation: CMS sessions, the insert-only audit log, and TOTP / lockout columns on `cms_users`.
 * Adds tables and nullable or defaulted columns only, so it is safe on a live database and needs no backfill.
 */
export class CmsFoundation1798200000000 implements MigrationInterface {
  name = 'CmsFoundation1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cms_audit_log" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cmsUserId" uuid, "cmsUserEmail" character varying(255), "action" character varying(64) NOT NULL, "entityType" character varying(64) NOT NULL, "entityId" character varying(128), "before" jsonb, "after" jsonb, "ip" character varying(64), "userAgent" character varying(256), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cms_audit_log" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_cms_audit_log_created" ON "cms_audit_log" ("createdAt") `);
    await queryRunner.query(`CREATE INDEX "IDX_cms_audit_log_entity" ON "cms_audit_log" ("entityType", "entityId") `);

    // Insert-only, enforced by the database as well as by the code: the app has no update/delete path, and this
    // stops one being added by mistake. (TRUNCATE by the table owner is still possible; this is not a defence against
    // someone with owner rights.)
    await queryRunner.query(`
      CREATE FUNCTION "cms_audit_log_insert_only"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'cms_audit_log is insert-only (% rejected)', TG_OP;
      END;
      $$`);
    await queryRunner.query(
      `CREATE TRIGGER "TRG_cms_audit_log_insert_only" BEFORE UPDATE OR DELETE ON "cms_audit_log" FOR EACH ROW EXECUTE FUNCTION "cms_audit_log_insert_only"()`,
    );

    await queryRunner.query(
      `CREATE TABLE "cms_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cmsUserId" uuid NOT NULL, "refreshTokenHash" character(64) NOT NULL, "previousTokenHash" character(64), "rotatedAt" TIMESTAMP WITH TIME ZONE, "ip" character varying(64), "userAgent" character varying(256), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lastUsedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "absoluteExpiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "revokedAt" TIMESTAMP WITH TIME ZONE, "revokedReason" character varying(32), CONSTRAINT "PK_cms_sessions" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cms_sessions_refresh_token_hash" ON "cms_sessions" ("refreshTokenHash") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cms_sessions_previous_token_hash" ON "cms_sessions" ("previousTokenHash") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cms_sessions_user_active" ON "cms_sessions" ("cmsUserId") WHERE "revokedAt" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "cms_sessions" ADD CONSTRAINT "FK_cms_sessions_cms_user" FOREIGN KEY ("cmsUserId") REFERENCES "cms_users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`ALTER TABLE "cms_users" ADD "totpSecretEnc" text`);
    await queryRunner.query(`ALTER TABLE "cms_users" ADD "totpEnabledAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "cms_users" ADD "totpLastStep" bigint`);
    await queryRunner.query(`ALTER TABLE "cms_users" ADD "failedLoginCount" integer NOT NULL DEFAULT '0'`);
    await queryRunner.query(`ALTER TABLE "cms_users" ADD "lockedUntil" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cms_users" DROP COLUMN "lockedUntil"`);
    await queryRunner.query(`ALTER TABLE "cms_users" DROP COLUMN "failedLoginCount"`);
    await queryRunner.query(`ALTER TABLE "cms_users" DROP COLUMN "totpLastStep"`);
    await queryRunner.query(`ALTER TABLE "cms_users" DROP COLUMN "totpEnabledAt"`);
    await queryRunner.query(`ALTER TABLE "cms_users" DROP COLUMN "totpSecretEnc"`);
    await queryRunner.query(`DROP TABLE "cms_sessions"`);
    await queryRunner.query(`DROP TABLE "cms_audit_log"`);
    await queryRunner.query(`DROP FUNCTION "cms_audit_log_insert_only"()`);
  }
}
