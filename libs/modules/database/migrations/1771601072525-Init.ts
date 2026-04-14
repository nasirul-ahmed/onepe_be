import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1771601072525 implements MigrationInterface {
    name = 'Init1771601072525'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "user_devices" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "deviceToken" character varying NOT NULL, "extraData" json, "isActive" boolean NOT NULL DEFAULT true, "lastActiveAt" TIMESTAMP, "invalidatedAt" TIMESTAMP, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_c9e7e648903a9e537347aba4371" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_28bd79e1b3f7c1168f0904ce24" ON "user_devices" ("user_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_0686b6e7672f5eb50602783d91" ON "user_devices" ("user_id", "deviceToken") `);
        await queryRunner.query(`CREATE TYPE "public"."payment_gateways_name_enum" AS ENUM('razorpay', 'cashfree', 'paytm', 'demo')`);
        await queryRunner.query(`CREATE TABLE "payment_gateways" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" "public"."payment_gateways_name_enum" NOT NULL, "isActive" boolean NOT NULL DEFAULT true, "config" jsonb NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_d905f911f872997feb55664dd7c" UNIQUE ("name"), CONSTRAINT "PK_2b022a3aafb792a1afe3e14e06f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "totalReferralEarnings"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "referralCount"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "referralCodeGeneratedAt"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "emailVerified"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "phoneVerified"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "passwordResetExpires"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "deviceInfo"`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_b7f8278f4e89249bb75c9a15899"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "referralCode"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "emailVerificationToken"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "phoneVerificationToken"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "passwordResetToken"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "pushToken"`);
        await queryRunner.query(`ALTER TABLE "otps" DROP COLUMN "purpose"`);
        await queryRunner.query(`ALTER TABLE "notifications" ADD "targetedDeviceIds" text`);
        await queryRunner.query(`ALTER TABLE "notifications" ADD "deliveryStats" json`);
        await queryRunner.query(`CREATE TYPE "public"."otps_type_enum" AS ENUM('phone_verification', 'email_verification', 'password_reset', 'login')`);
        await queryRunner.query(`ALTER TABLE "otps" ADD "type" "public"."otps_type_enum" NOT NULL DEFAULT 'login'`);
        await queryRunner.query(`ALTER TABLE "otps" ADD "attempts" integer`);
        await queryRunner.query(`DROP INDEX "public"."IDX_78207b2dc2b0d717649e89d3fc"`);
        await queryRunner.query(`ALTER TYPE "public"."notifications_status_enum" RENAME TO "notifications_status_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."notifications_status_enum" AS ENUM('pending', 'sent', 'delivered', 'failed', 'read', 'partially_sent')`);
        await queryRunner.query(`ALTER TABLE "notifications" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "notifications" ALTER COLUMN "status" TYPE "public"."notifications_status_enum" USING "status"::"text"::"public"."notifications_status_enum"`);
        await queryRunner.query(`ALTER TABLE "notifications" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."notifications_status_enum_old"`);
        await queryRunner.query(`CREATE INDEX "IDX_692a909ee0fa9383e7859f9b40" ON "notifications" ("userId") `);
        await queryRunner.query(`CREATE INDEX "IDX_78207b2dc2b0d717649e89d3fc" ON "notifications" ("userId", "status") `);
        await queryRunner.query(`ALTER TABLE "user_devices" ADD CONSTRAINT "FK_28bd79e1b3f7c1168f0904ce241" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user_devices" DROP CONSTRAINT "FK_28bd79e1b3f7c1168f0904ce241"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_78207b2dc2b0d717649e89d3fc"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_692a909ee0fa9383e7859f9b40"`);
        await queryRunner.query(`CREATE TYPE "public"."notifications_status_enum_old" AS ENUM('pending', 'sent', 'delivered', 'failed', 'read')`);
        await queryRunner.query(`ALTER TABLE "notifications" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "notifications" ALTER COLUMN "status" TYPE "public"."notifications_status_enum_old" USING "status"::"text"::"public"."notifications_status_enum_old"`);
        await queryRunner.query(`ALTER TABLE "notifications" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."notifications_status_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."notifications_status_enum_old" RENAME TO "notifications_status_enum"`);
        await queryRunner.query(`CREATE INDEX "IDX_78207b2dc2b0d717649e89d3fc" ON "notifications" ("status", "userId") `);
        await queryRunner.query(`ALTER TABLE "otps" DROP COLUMN "attempts"`);
        await queryRunner.query(`ALTER TABLE "otps" DROP COLUMN "type"`);
        await queryRunner.query(`DROP TYPE "public"."otps_type_enum"`);
        await queryRunner.query(`ALTER TABLE "notifications" DROP COLUMN "deliveryStats"`);
        await queryRunner.query(`ALTER TABLE "notifications" DROP COLUMN "targetedDeviceIds"`);
        await queryRunner.query(`ALTER TABLE "otps" ADD "purpose" character varying NOT NULL DEFAULT 'login'`);
        await queryRunner.query(`ALTER TABLE "users" ADD "pushToken" character varying`);
        await queryRunner.query(`ALTER TABLE "users" ADD "passwordResetToken" character varying`);
        await queryRunner.query(`ALTER TABLE "users" ADD "phoneVerificationToken" character varying`);
        await queryRunner.query(`ALTER TABLE "users" ADD "emailVerificationToken" character varying`);
        await queryRunner.query(`ALTER TABLE "users" ADD "referralCode" character varying`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "UQ_b7f8278f4e89249bb75c9a15899" UNIQUE ("referralCode")`);
        await queryRunner.query(`ALTER TABLE "users" ADD "deviceInfo" json`);
        await queryRunner.query(`ALTER TABLE "users" ADD "passwordResetExpires" TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE "users" ADD "phoneVerified" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "users" ADD "emailVerified" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "users" ADD "referralCodeGeneratedAt" TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE "users" ADD "referralCount" integer NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE "users" ADD "totalReferralEarnings" numeric(12,2) NOT NULL DEFAULT '0'`);
        await queryRunner.query(`DROP TABLE "payment_gateways"`);
        await queryRunner.query(`DROP TYPE "public"."payment_gateways_name_enum"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0686b6e7672f5eb50602783d91"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_28bd79e1b3f7c1168f0904ce24"`);
        await queryRunner.query(`DROP TABLE "user_devices"`);
    }

}
