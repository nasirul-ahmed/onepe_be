import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the runtime tables that no earlier migration created (they previously existed only in DBs
 * built with `synchronize`): app_services, mobile_plans, operator_circles, service_orders, user_preferences.
 *
 * Deliberately back-dated so it sorts FIRST: SeedDummyJioPlans1710000000000 inserts into mobile_plans and
 * CreatePaymentWebhookEvents1766000000000 needs uuid-ossp. Existing migrations stay untouched (they are
 * immutable). None of these tables references a table created by Init1778064514405, so running first is safe.
 * Generated with migration:generate from DATABASE_ENTITIES against a DB holding the earlier migrations.
 */
export class CreateMissingTables1700000000000 implements MigrationInterface {
  name = 'CreateMissingTables1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Every uuid primary key in the schema defaults to uuid_generate_v4(); no migration created it before.
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(`
            CREATE TYPE "public"."app_services_type_enum" AS ENUM('recharge', 'bill', 'finance', 'other')
        `);
    await queryRunner.query(`
            CREATE TABLE "app_services" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "name" character varying NOT NULL,
                "slug" character varying NOT NULL,
                "type" "public"."app_services_type_enum" NOT NULL,
                "category" character varying NOT NULL,
                "icon" character varying,
                "isPopular" boolean NOT NULL DEFAULT false,
                "priority" integer NOT NULL DEFAULT '0',
                "route" character varying,
                "discountPercentage" double precision,
                "discountLabel" character varying,
                "metadata" jsonb,
                "keywords" text array,
                "isActive" boolean NOT NULL DEFAULT true,
                "displayOrder" integer NOT NULL DEFAULT '0',
                CONSTRAINT "PK_80683ae57565f20f26483055b52" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_8d46235f95225d2fad1d1dd7e8" ON "app_services" ("name")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."mobile_plans_plantype_enum" AS ENUM('prepaid', 'postpaid', 'dongle')
        `);
    await queryRunner.query(`
            CREATE TABLE "mobile_plans" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "operatorId" character varying NOT NULL,
                "circleId" character varying NOT NULL,
                "providerPlanId" character varying(64),
                "planName" character varying,
                "planType" "public"."mobile_plans_plantype_enum" NOT NULL DEFAULT 'prepaid',
                "amount" numeric(10, 2) NOT NULL,
                "validity" character varying,
                "validityInDays" integer,
                "data" character varying,
                "benefits" jsonb,
                "description" character varying NOT NULL,
                "planCategory" character varying NOT NULL,
                "isPopular" boolean NOT NULL DEFAULT false,
                "metadata" jsonb,
                "syncedAt" TIMESTAMP NOT NULL,
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_4f427e7f6803bf84d3bcc626e36" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "UQ_mobile_plans_operator_circle_provider_plan" ON "mobile_plans" ("operatorId", "circleId", "providerPlanId")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_e09a163bb1d57b609479ea8d42" ON "mobile_plans" ("operatorId", "circleId", "planType")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_4eb0b288045bbf473bc1fbfb96" ON "mobile_plans" ("operatorId", "circleId")
        `);
    await queryRunner.query(`
            CREATE TABLE "operator_circles" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "operatorId" character varying NOT NULL,
                "operatorName" character varying NOT NULL,
                "circleId" character varying NOT NULL,
                "circleName" character varying NOT NULL,
                "providerIds" jsonb NOT NULL DEFAULT '{}',
                "isActive" boolean NOT NULL DEFAULT true,
                "syncEnabled" boolean NOT NULL DEFAULT true,
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_dd350934b653ba043f6afe63b5a" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "IDX_3dd1bf0c0769afe752e7f49e86" ON "operator_circles" ("operatorId", "circleId")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."service_orders_servicetype_enum" AS ENUM(
                'MOBILE_RECHARGE',
                'DTH',
                'FASTAG',
                'WATER_BILL',
                'GAS_BILL',
                'ELECTRICITY',
                'BROADBAND',
                'CREDIT_CARD_BILL'
            )
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."service_orders_status_enum" AS ENUM(
                'INITIATED',
                'PROCESSING',
                'PENDING',
                'SUCCESS',
                'FAILED'
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "service_orders" (
                "id" character varying NOT NULL,
                "userId" character varying NOT NULL,
                "transactionId" character varying NOT NULL,
                "serviceType" "public"."service_orders_servicetype_enum" NOT NULL,
                "status" "public"."service_orders_status_enum" NOT NULL DEFAULT 'INITIATED',
                "targetIdentifier" character varying NOT NULL,
                "amount" numeric(10, 2) NOT NULL,
                "providerId" character varying,
                "providerReferenceId" character varying,
                "providerRaw" jsonb,
                "failureReason" character varying,
                "retryCount" integer NOT NULL DEFAULT '0',
                "nextRetryAt" TIMESTAMP WITH TIME ZONE,
                "metadata" jsonb NOT NULL DEFAULT '{}',
                "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "completedAt" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_914aa74962ee83b10614ea2095d" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_e65d8ec50e246828d94c031354" ON "service_orders" ("transactionId")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_6d293c6f68199baab344b5b079" ON "service_orders" ("providerReferenceId")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_ae0e2cb1b9f3b4b9799fb74fdb" ON "service_orders" ("serviceType", "status")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_42bd48974dd655c45167048ca0" ON "service_orders" ("userId", "serviceType")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_6bf3e3f41a52fc4e2f41922a05" ON "service_orders" ("userId", "createdAt")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."user_preferences_userpreferredtheme_enum" AS ENUM('light', 'dark')
        `);
    await queryRunner.query(`
            CREATE TABLE "user_preferences" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "userId" uuid NOT NULL,
                "savedContacts" jsonb NOT NULL DEFAULT '[]',
                "notificationPreferences" jsonb NOT NULL DEFAULT '{"channels":{"email":true,"sms":true,"push":true,"in_app":true},"categories":{"transaction":true,"security":true,"promotional":false,"system":true,"wallet":true,"recharge":true}}',
                "preferredLanguage" character varying NOT NULL DEFAULT 'en',
                "preferredCurrency" character varying NOT NULL DEFAULT 'INR',
                "userPreferredTheme" "public"."user_preferences_userpreferredtheme_enum" NOT NULL DEFAULT 'light',
                "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
                "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
                CONSTRAINT "PK_e8cfb5b31af61cd363a6b6d7c25" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_b6202d1cacc63a0b9c8dac2abd" ON "user_preferences" ("userId")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // uuid-ossp is not dropped: tables from later migrations depend on it.
    await queryRunner.query(`
            DROP INDEX "public"."IDX_b6202d1cacc63a0b9c8dac2abd"
        `);
    await queryRunner.query(`
            DROP TABLE "user_preferences"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."user_preferences_userpreferredtheme_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_6bf3e3f41a52fc4e2f41922a05"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_42bd48974dd655c45167048ca0"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_ae0e2cb1b9f3b4b9799fb74fdb"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_6d293c6f68199baab344b5b079"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_e65d8ec50e246828d94c031354"
        `);
    await queryRunner.query(`
            DROP TABLE "service_orders"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."service_orders_status_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."service_orders_servicetype_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_3dd1bf0c0769afe752e7f49e86"
        `);
    await queryRunner.query(`
            DROP TABLE "operator_circles"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_4eb0b288045bbf473bc1fbfb96"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_e09a163bb1d57b609479ea8d42"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."UQ_mobile_plans_operator_circle_provider_plan"
        `);
    await queryRunner.query(`
            DROP TABLE "mobile_plans"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."mobile_plans_plantype_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_8d46235f95225d2fad1d1dd7e8"
        `);
    await queryRunner.query(`
            DROP TABLE "app_services"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."app_services_type_enum"
        `);
  }
}
