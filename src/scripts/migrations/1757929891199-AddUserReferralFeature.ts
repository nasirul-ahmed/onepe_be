import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserReferralFeature1757929891199 implements MigrationInterface {
  name = 'AddUserReferralFeature1757929891199';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "invitation_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "key" character varying NOT NULL, "value" text NOT NULL, "description" character varying NOT NULL, "type" "public"."invitation_configs_type_enum" NOT NULL DEFAULT 'string', "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedBy" character varying, CONSTRAINT "UQ_4a31232c921b804a1a2ca16bb1e" UNIQUE ("key"), CONSTRAINT "PK_d7a6a71088a07c4de449bfa1230" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "invitations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "referralCode" character varying NOT NULL, "invitedEmail" character varying, "invitedPhone" character varying, "status" "public"."invitations_status_enum" NOT NULL DEFAULT 'pending', "inviterRewardAmount" numeric(12,2) NOT NULL DEFAULT '0', "inviteeRewardAmount" numeric(12,2) NOT NULL DEFAULT '0', "inviterRewardTransactionId" character varying, "inviteeRewardTransactionId" character varying, "expiresAt" TIMESTAMP NOT NULL, "acceptedAt" TIMESTAMP, "inviterId" uuid NOT NULL, "invitedUserId" uuid, "metadata" json, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_5dec98cfdfd562e4ad3648bbb07" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_9e76e5779551e712df57290476" ON "invitations" ("inviterId", "status") `);
    await queryRunner.query(`CREATE INDEX "IDX_52dd90e1621bcd0be338e6e927" ON "invitations" ("invitedPhone") `);
    await queryRunner.query(`CREATE INDEX "IDX_05aa699330f2ee548e19463936" ON "invitations" ("invitedEmail") `);
    await queryRunner.query(`CREATE INDEX "IDX_dcb87aeb0523d78e35e4bfe9e9" ON "invitations" ("referralCode") `);
    await queryRunner.query(
      `CREATE TABLE "user_referral_stats" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "totalInvitesSent" integer NOT NULL DEFAULT '0', "totalInvitesAccepted" integer NOT NULL DEFAULT '0', "totalEarnings" numeric(12,2) NOT NULL DEFAULT '0', "pendingEarnings" numeric(12,2) NOT NULL DEFAULT '0', "successfulReferrals" integer NOT NULL DEFAULT '0', "monthlyStats" json, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "REL_947c461ce2b96ba85d7ecd29a9" UNIQUE ("userId"), CONSTRAINT "PK_1fb9c28344fc4330d732015772f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "firstName" character varying, "lastName" character varying, "email" character varying, "phone" character varying, "password" character varying, "role" "public"."users_role_enum" NOT NULL DEFAULT 'user', "status" "public"."users_status_enum" NOT NULL DEFAULT 'pending_verification', "authMethod" "public"."users_authmethod_enum" NOT NULL DEFAULT 'mobile', "emailVerified" boolean NOT NULL DEFAULT false, "phoneVerified" boolean NOT NULL DEFAULT false, "emailVerificationToken" character varying, "phoneVerificationToken" character varying, "passwordResetToken" character varying, "passwordResetExpires" TIMESTAMP, "lastLogin" TIMESTAMP, "lastLoginIp" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "pushToken" character varying, "deviceInfo" json, "notificationSettings" json, "referralCode" character varying, "totalReferralEarnings" numeric(12,2) NOT NULL DEFAULT '0', "referralCount" integer NOT NULL DEFAULT '0', "referralCodeGeneratedAt" TIMESTAMP, CONSTRAINT "UQ_b7f8278f4e89249bb75c9a15899" UNIQUE ("referralCode"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e2dd77cb8a46c78d8ea34de039" ON "users" ("email") WHERE "email" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_875541f7dbe1b8565414f9f80b" ON "users" ("phone") WHERE "phone" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "invitations" ADD CONSTRAINT "FK_925ca5a02bf01ec03252a3050fd" FOREIGN KEY ("inviterId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "invitations" ADD CONSTRAINT "FK_3eac42453dddb5edbfb8bf66a53" FOREIGN KEY ("invitedUserId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_referral_stats" ADD CONSTRAINT "FK_947c461ce2b96ba85d7ecd29a96" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" ADD CONSTRAINT "FK_692a909ee0fa9383e7859f9b406" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallets" ADD CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD CONSTRAINT "FK_6bb58f2b6e30cb51a6504599f41" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preferences" ADD CONSTRAINT "FK_b70c44e8b00757584a393225593" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "notification_preferences" DROP CONSTRAINT "FK_b70c44e8b00757584a393225593"`);
    await queryRunner.query(`ALTER TABLE "transactions" DROP CONSTRAINT "FK_6bb58f2b6e30cb51a6504599f41"`);
    await queryRunner.query(`ALTER TABLE "wallets" DROP CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97"`);
    await queryRunner.query(`ALTER TABLE "notifications" DROP CONSTRAINT "FK_692a909ee0fa9383e7859f9b406"`);
    await queryRunner.query(`ALTER TABLE "user_referral_stats" DROP CONSTRAINT "FK_947c461ce2b96ba85d7ecd29a96"`);
    await queryRunner.query(`ALTER TABLE "invitations" DROP CONSTRAINT "FK_3eac42453dddb5edbfb8bf66a53"`);
    await queryRunner.query(`ALTER TABLE "invitations" DROP CONSTRAINT "FK_925ca5a02bf01ec03252a3050fd"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_875541f7dbe1b8565414f9f80b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_e2dd77cb8a46c78d8ea34de039"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TABLE "user_referral_stats"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_dcb87aeb0523d78e35e4bfe9e9"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_05aa699330f2ee548e19463936"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_52dd90e1621bcd0be338e6e927"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_9e76e5779551e712df57290476"`);
    await queryRunner.query(`DROP TABLE "invitations"`);
    await queryRunner.query(`DROP TABLE "invitation_configs"`);
  }
}
