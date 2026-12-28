import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_TABLES = ['invitations', 'invitation_configs', 'user_referral_stats'];

/**
 * Invite codes, scratch cards and their budgets. Replaces the never-used invitation tables, and stops if one of them
 * holds data. Starts with ₹5 per invite and small cash prizes, each with a ₹1,000 budget; staff change them in the CMS.
 */
export class InvitesAndRewards1799000000000 implements MigrationInterface {
  name = 'InvitesAndRewards1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of OLD_TABLES) {
      const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM "${table}"`);
      if (n > 0) throw new Error(`Migration stopped, nothing changed: "${table}" has ${n} rows. Save them first.`);
    }
    for (const table of OLD_TABLES) await queryRunner.query(`DROP TABLE "${table}"`);
    await queryRunner.query(`DROP TYPE "public"."invitations_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."invitation_configs_type_enum"`);

    await queryRunner.query(`ALTER TABLE "users" ADD "inviteCode" character varying(12)`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_invite_code" ON "users" ("inviteCode") WHERE "inviteCode" IS NOT NULL`,
    );

    await queryRunner.query(
      `CREATE TABLE "referrals" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "inviterId" uuid NOT NULL, "inviteeId" uuid NOT NULL, "code" character varying(12) NOT NULL, "rewardPaise" integer NOT NULL DEFAULT '0', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_referrals_invitee" UNIQUE ("inviteeId"), CONSTRAINT "CHK_referrals_not_self" CHECK ("inviterId" <> "inviteeId"), CONSTRAINT "CHK_referrals_reward_not_negative" CHECK ("rewardPaise" >= 0), CONSTRAINT "PK_referrals" PRIMARY KEY ("id"), CONSTRAINT "FK_referrals_inviter" FOREIGN KEY ("inviterId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_referrals_invitee" FOREIGN KEY ("inviteeId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_referrals_inviter_created" ON "referrals" ("inviterId", "createdAt")`);

    await queryRunner.query(
      `CREATE TABLE "reward_campaigns" ("trigger" character varying(32) NOT NULL, "isActive" boolean NOT NULL DEFAULT false, "amountPaise" integer NOT NULL DEFAULT '0', "minAmountPaise" integer NOT NULL DEFAULT '0', "monthlyLimitPerUser" integer NOT NULL DEFAULT '0', "budgetPaise" integer NOT NULL DEFAULT '0', "spentPaise" integer NOT NULL DEFAULT '0', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_reward_campaigns_budget" CHECK ("spentPaise" >= 0 AND "spentPaise" <= "budgetPaise"), CONSTRAINT "CHK_reward_campaigns_amounts" CHECK ("amountPaise" >= 0 AND "minAmountPaise" >= 0 AND "monthlyLimitPerUser" >= 0), CONSTRAINT "PK_reward_campaigns" PRIMARY KEY ("trigger"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "reward_prizes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "trigger" character varying(32) NOT NULL, "kind" character varying(8) NOT NULL, "amountPaise" integer NOT NULL DEFAULT '0', "title" character varying(120) NOT NULL, "brandName" character varying(64), "brandLogoUrl" character varying(500), "terms" character varying(1000), "redeemUrl" character varying(500), "sharedCode" character varying(64), "usesUniqueCodes" boolean NOT NULL DEFAULT false, "weight" integer NOT NULL DEFAULT '1', "maxCards" integer, "issuedCount" integer NOT NULL DEFAULT '0', "validUntil" TIMESTAMP WITH TIME ZONE, "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_reward_prizes_values" CHECK ("weight" > 0 AND "issuedCount" >= 0 AND ("maxCards" IS NULL OR "issuedCount" <= "maxCards") AND (("kind" = 'cash' AND "amountPaise" > 0) OR ("kind" = 'brand' AND "amountPaise" = 0))), CONSTRAINT "PK_reward_prizes" PRIMARY KEY ("id"), CONSTRAINT "FK_reward_prizes_campaign" FOREIGN KEY ("trigger") REFERENCES "reward_campaigns"("trigger") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_reward_prizes_trigger" ON "reward_prizes" ("trigger")`);

    await queryRunner.query(
      `CREATE TABLE "scratch_cards" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "trigger" character varying(32) NOT NULL, "sourceId" character varying(64) NOT NULL, "prizeId" uuid NOT NULL, "kind" character varying(8) NOT NULL, "amountPaise" integer NOT NULL DEFAULT '0', "title" character varying(120) NOT NULL, "brandName" character varying(64), "brandLogoUrl" character varying(500), "terms" character varying(1000), "redeemUrl" character varying(500), "couponCode" character varying(64), "validUntil" TIMESTAMP WITH TIME ZONE, "scratchedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_scratch_cards_user_trigger" UNIQUE ("userId", "trigger"), CONSTRAINT "CHK_scratch_cards_amount" CHECK (("kind" = 'cash' AND "amountPaise" > 0) OR ("kind" = 'brand' AND "amountPaise" = 0)), CONSTRAINT "PK_scratch_cards" PRIMARY KEY ("id"), CONSTRAINT "FK_scratch_cards_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_scratch_cards_prize" FOREIGN KEY ("prizeId") REFERENCES "reward_prizes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_scratch_cards_user_created" ON "scratch_cards" ("userId", "createdAt")`);

    await queryRunner.query(
      `CREATE TABLE "reward_coupon_codes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "prizeId" uuid NOT NULL, "code" character varying(64) NOT NULL, "cardId" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_reward_coupon_codes_prize_code" UNIQUE ("prizeId", "code"), CONSTRAINT "UQ_reward_coupon_codes_card" UNIQUE ("cardId"), CONSTRAINT "PK_reward_coupon_codes" PRIMARY KEY ("id"), CONSTRAINT "FK_reward_coupon_codes_prize" FOREIGN KEY ("prizeId") REFERENCES "reward_prizes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_reward_coupon_codes_card" FOREIGN KEY ("cardId") REFERENCES "scratch_cards"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reward_coupon_codes_free" ON "reward_coupon_codes" ("prizeId") WHERE "cardId" IS NULL`,
    );

    await queryRunner.query(
      `INSERT INTO "reward_campaigns" ("trigger", "isActive", "amountPaise", "minAmountPaise", "monthlyLimitPerUser", "budgetPaise")
       VALUES ('INVITE', true, 500, 0, 20, 100000),
              ('FIRST_RECHARGE', true, 0, 10000, 0, 100000),
              ('FIRST_TOPUP', true, 0, 10000, 0, 100000)`,
    );
    await queryRunner.query(
      `INSERT INTO "reward_prizes" ("trigger", "kind", "amountPaise", "title", "weight")
       SELECT c."trigger", 'cash', p.amount, p.title, p.weight
         FROM "reward_campaigns" c,
              (VALUES (200, '₹2 cashback', 6), (500, '₹5 cashback', 3), (1000, '₹10 cashback', 1)) AS p(amount, title, weight)
        WHERE c."trigger" <> 'INVITE'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = await queryRunner.query(
      `SELECT (SELECT count(*) FROM "referrals")::int + (SELECT count(*) FROM "scratch_cards")::int AS n`,
    );
    if (n > 0) throw new Error(`Can't undo: ${n} invites or scratch cards exist, and some may have been paid.`);

    for (const table of ['reward_coupon_codes', 'scratch_cards', 'reward_prizes', 'reward_campaigns', 'referrals']) {
      await queryRunner.query(`DROP TABLE "${table}"`);
    }
    await queryRunner.query(`DROP INDEX "public"."UQ_users_invite_code"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "inviteCode"`);

    // As the Init migration made them, so that undoing Init still works.
    await queryRunner.query(
      `CREATE TABLE "user_referral_stats" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "totalInvitesSent" integer NOT NULL DEFAULT '0', "totalInvitesAccepted" integer NOT NULL DEFAULT '0', "totalEarnings" numeric(12,2) NOT NULL DEFAULT '0', "pendingEarnings" numeric(12,2) NOT NULL DEFAULT '0', "successfulReferrals" integer NOT NULL DEFAULT '0', "monthlyStats" json, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "REL_947c461ce2b96ba85d7ecd29a9" UNIQUE ("userId"), CONSTRAINT "PK_1fb9c28344fc4330d732015772f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."invitation_configs_type_enum" AS ENUM('string', 'number', 'boolean', 'json')`,
    );
    await queryRunner.query(
      `CREATE TABLE "invitation_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "key" character varying NOT NULL, "value" text NOT NULL, "description" character varying NOT NULL, "type" "public"."invitation_configs_type_enum" NOT NULL DEFAULT 'string', "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedBy" character varying, CONSTRAINT "UQ_4a31232c921b804a1a2ca16bb1e" UNIQUE ("key"), CONSTRAINT "PK_d7a6a71088a07c4de449bfa1230" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."invitations_status_enum" AS ENUM('pending', 'accepted', 'expired', 'revoked')`,
    );
    await queryRunner.query(
      `CREATE TABLE "invitations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "referralCode" character varying NOT NULL, "invitedEmail" character varying, "invitedPhone" character varying, "status" "public"."invitations_status_enum" NOT NULL DEFAULT 'pending', "inviterRewardAmount" numeric(12,2) NOT NULL DEFAULT '0', "inviteeRewardAmount" numeric(12,2) NOT NULL DEFAULT '0', "inviterRewardTransactionId" character varying, "inviteeRewardTransactionId" character varying, "expiresAt" TIMESTAMP NOT NULL, "acceptedAt" TIMESTAMP, "inviterId" uuid NOT NULL, "invitedUserId" uuid, "metadata" json, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_5dec98cfdfd562e4ad3648bbb07" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_9e76e5779551e712df57290476" ON "invitations" ("inviterId", "status")`);
    await queryRunner.query(`CREATE INDEX "IDX_52dd90e1621bcd0be338e6e927" ON "invitations" ("invitedPhone")`);
    await queryRunner.query(`CREATE INDEX "IDX_05aa699330f2ee548e19463936" ON "invitations" ("invitedEmail")`);
    await queryRunner.query(`CREATE INDEX "IDX_dcb87aeb0523d78e35e4bfe9e9" ON "invitations" ("referralCode")`);
    await queryRunner.query(
      `ALTER TABLE "user_referral_stats" ADD CONSTRAINT "FK_947c461ce2b96ba85d7ecd29a96" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "invitations" ADD CONSTRAINT "FK_925ca5a02bf01ec03252a3050fd" FOREIGN KEY ("inviterId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "invitations" ADD CONSTRAINT "FK_3eac42453dddb5edbfb8bf66a53" FOREIGN KEY ("invitedUserId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }
}
