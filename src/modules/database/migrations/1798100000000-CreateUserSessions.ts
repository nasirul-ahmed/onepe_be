import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase A: sessions move from Redis-only to Postgres (`user_sessions`). Existing Redis sessions are not copied here:
 * each one is upgraded to a row on its next refresh, so nobody is logged out by the deploy.
 */
export class CreateUserSessions1798100000000 implements MigrationInterface {
  name = 'CreateUserSessions1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_sessions" (
        "id" character varying(36) NOT NULL, -- uuid, or a legacy nanoid session id kept on upgrade
        "userId" uuid NOT NULL,
        "refreshTokenHash" character(64) NOT NULL,
        "previousTokenHash" character(64),
        "rotatedAt" TIMESTAMP WITH TIME ZONE,
        "deviceId" character varying(128),
        "platform" character varying(16) NOT NULL,
        "deviceName" character varying(128),
        "appVersion" character varying(32),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "lastUsedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "absoluteExpiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "revokedAt" TIMESTAMP WITH TIME ZONE,
        "revokedReason" character varying(32),
        CONSTRAINT "PK_user_sessions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_sessions_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_user_sessions_refresh_token_hash" ON "user_sessions" ("refreshTokenHash")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_sessions_previous_token_hash" ON "user_sessions" ("previousTokenHash")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_sessions_user_active" ON "user_sessions" ("userId") WHERE "revokedAt" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_sessions"`);
  }
}
