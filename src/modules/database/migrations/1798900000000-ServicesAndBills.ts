import { MigrationInterface, QueryRunner } from 'typeorm';

/** [slug, name, type, category, icon, screen, billerCategory, popular, order, keywords, shown] */
const SERVICES: [string, string, string, string, string, string, string | null, boolean, number, string[], boolean][] =
  [
    [
      'recharge',
      'Mobile Recharge',
      'recharge',
      'recharge',
      'smartphone',
      'mobile_recharge',
      null,
      true,
      1,
      ['recharge', 'mobile', 'topup', 'prepaid'],
      true,
    ],
    [
      'dth',
      'DTH Recharge',
      'recharge',
      'recharge',
      'tv',
      'bill_payment',
      'dth',
      false,
      2,
      ['dth', 'tv', 'recharge', 'dish'],
      true,
    ],
    [
      'electricity',
      'Electricity',
      'bill',
      'bill',
      'lightbulb',
      'bill_payment',
      'electricity',
      true,
      3,
      ['electricity', 'bill', 'power'],
      true,
    ],
    [
      'water',
      'Water',
      'bill',
      'bill',
      'droplets',
      'bill_payment',
      'water',
      false,
      4,
      ['water', 'bill', 'utility'],
      true,
    ],
    ['gas', 'Gas', 'bill', 'bill', 'flame', 'bill_payment', 'gas', true, 5, ['gas', 'lpg', 'cylinder', 'bill'], true],
    [
      'fastag',
      'FASTag Recharge',
      'recharge',
      'recharge',
      'car',
      'bill_payment',
      'fastag',
      true,
      6,
      ['fastag', 'toll', 'vehicle'],
      true,
    ],
    [
      'credit-card',
      'Credit Card Bill',
      'finance',
      'bill',
      'credit-card',
      'bill_payment',
      'credit-card',
      true,
      7,
      ['credit card', 'credit-card', 'bill', 'payment'],
      true,
    ],
    [
      'insurance',
      'Insurance Premium',
      'finance',
      'finance',
      'shield',
      'bill_payment',
      'insurance',
      false,
      8,
      ['insurance', 'premium', 'policy'],
      true,
    ],
    [
      'education-fees',
      'Education Fees',
      'bill',
      'finance',
      'graduation-cap',
      'bill_payment',
      'education',
      false,
      9,
      ['education', 'fees', 'school', 'college'],
      true,
    ],
    [
      'rent',
      'Rent Payment',
      'finance',
      'finance',
      'house',
      'bill_payment',
      'rent',
      false,
      10,
      ['rent', 'house', 'payment'],
      false,
    ],
    [
      'loan-emi',
      'Loan EMI',
      'finance',
      'finance',
      'hand-coins',
      'bill_payment',
      'loan-emi',
      false,
      11,
      ['loan', 'emi', 'finance'],
      false,
    ],
  ];

const NEW_SERVICE_TYPES = ['INSURANCE', 'EDUCATION', 'BILL_PAYMENT'];

/**
 * The server decides which services the app shows and which built-in screen each one opens; billers and bill quotes for
 * the bill payment screen. Adds the current services (Rent and Loan EMI hidden) without touching rows that exist.
 */
export class ServicesAndBills1798900000000 implements MigrationInterface {
  name = 'ServicesAndBills1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = await queryRunner.query(
      `SELECT count(*)::int AS n FROM (SELECT slug FROM app_services GROUP BY slug HAVING count(*) > 1) d`,
    );
    if (n > 0) {
      throw new Error(
        `Migration stopped, nothing changed: ${n} service slugs are used more than once. Fix them, then run it again.`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "app_services" ADD "screen" character varying(32) NOT NULL DEFAULT 'bill_payment'`,
    );
    await queryRunner.query(`ALTER TABLE "app_services" ADD "billerCategory" character varying(32)`);
    await queryRunner.query(`ALTER TABLE "app_services" ADD CONSTRAINT "UQ_app_services_slug" UNIQUE ("slug")`);
    // Rows staff made earlier: link them to their screen. The slug was the only link until now.
    await queryRunner.query(
      `UPDATE "app_services" SET "screen" = 'mobile_recharge' WHERE slug IN ('recharge', 'mobile-recharge')`,
    );
    for (const [slug, name, type, category, icon, screen, biller, popular, order, keywords, shown] of SERVICES) {
      if (biller) {
        await queryRunner.query(`UPDATE "app_services" SET "billerCategory" = $1 WHERE slug = $2`, [biller, slug]);
      }
      await queryRunner.query(
        `INSERT INTO "app_services" (slug, name, type, category, icon, screen, "billerCategory", "isPopular", "displayOrder",
                                     keywords, "isActive", route)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (slug) DO NOTHING`,
        [slug, name, type, category, icon, screen, biller, popular, order, keywords, shown, `/services/${slug}`],
      );
    }

    for (const type of NEW_SERVICE_TYPES) {
      await queryRunner.query(
        `ALTER TYPE "public"."service_orders_servicetype_enum" ADD VALUE IF NOT EXISTS '${type}'`,
      );
    }

    await queryRunner.query(
      `CREATE TABLE "billers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "providerCode" character varying(32) NOT NULL, "code" character varying(64) NOT NULL, "name" character varying(128) NOT NULL, "category" character varying(32) NOT NULL, "region" character varying(64), "fields" jsonb NOT NULL, "amountMode" character varying(8) NOT NULL, "isActive" boolean NOT NULL DEFAULT true, "isOffered" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_billers_provider_code" UNIQUE ("providerCode", "code"), CONSTRAINT "PK_billers" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_billers_category" ON "billers" ("category")`);

    await queryRunner.query(
      `CREATE TABLE "bill_quotes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "billerId" uuid NOT NULL, "serviceSlug" character varying(64) NOT NULL, "customerNumber" character varying(64) NOT NULL, "inputs" jsonb NOT NULL, "customerName" character varying(128), "billNumber" character varying(64), "dueDate" date, "amountMode" character varying(8) NOT NULL, "amount" numeric(10,2), "minAmount" numeric(10,2) NOT NULL, "maxAmount" numeric(10,2) NOT NULL, "details" jsonb NOT NULL DEFAULT '[]', "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_bill_quotes" PRIMARY KEY ("id"), CONSTRAINT "FK_bill_quotes_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION, CONSTRAINT "FK_bill_quotes_biller" FOREIGN KEY ("billerId") REFERENCES "billers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_bill_quotes_user_created" ON "bill_quotes" ("userId", "createdAt")`);

    await queryRunner.query(`ALTER TABLE "service_orders" ADD "billQuoteId" uuid`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_service_orders_bill_quote" ON "service_orders" ("billQuoteId") WHERE "billQuoteId" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // No payment may slip in between the count and the changes.
    await queryRunner.query(`LOCK TABLE "service_orders" IN ACCESS EXCLUSIVE MODE`);
    const [{ n }] = await queryRunner.query(
      `SELECT count(*)::int AS n FROM service_orders WHERE "serviceType"::text = ANY($1) OR "billQuoteId" IS NOT NULL`,
      [NEW_SERVICE_TYPES],
    );
    if (n > 0) throw new Error(`Can't undo: ${n} bill payments exist.`);

    await queryRunner.query(`DROP INDEX "public"."UQ_service_orders_bill_quote"`);
    await queryRunner.query(`ALTER TABLE "service_orders" DROP COLUMN "billQuoteId"`);
    await queryRunner.query(`DROP TABLE "bill_quotes"`);
    await queryRunner.query(`DROP TABLE "billers"`);
    // Postgres can't remove enum values, so the type is rebuilt.
    await queryRunner.query(
      `ALTER TYPE "public"."service_orders_servicetype_enum" RENAME TO "service_orders_servicetype_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."service_orders_servicetype_enum" AS ENUM('MOBILE_RECHARGE', 'DTH', 'FASTAG', 'WATER_BILL', 'GAS_BILL', 'ELECTRICITY', 'BROADBAND', 'CREDIT_CARD_BILL')`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_orders" ALTER COLUMN "serviceType" TYPE "public"."service_orders_servicetype_enum" USING "serviceType"::text::"public"."service_orders_servicetype_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."service_orders_servicetype_enum_old"`);
    // The services stay: staff may have changed them.
    await queryRunner.query(`ALTER TABLE "app_services" DROP CONSTRAINT "UQ_app_services_slug"`);
    await queryRunner.query(`ALTER TABLE "app_services" DROP COLUMN "billerCategory"`);
    await queryRunner.query(`ALTER TABLE "app_services" DROP COLUMN "screen"`);
  }
}
