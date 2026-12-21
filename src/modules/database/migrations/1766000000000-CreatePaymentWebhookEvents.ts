import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePaymentWebhookEvents1766000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "payment_webhook_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "gateway" character varying(32) NOT NULL,
        "eventId" character varying(255) NOT NULL,
        "gatewayOrderId" character varying(255),
        "gatewayPaymentId" character varying(255),
        "status" character varying(32),
        "processedAt" TIMESTAMP WITH TIME ZONE,
        "receivedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_webhook_events" PRIMARY KEY ("id")
      )
    `);

    // The idempotency guarantee for every gateway webhook: one row per (gateway, event).
    await queryRunner.query(`
      ALTER TABLE "payment_webhook_events"
      ADD CONSTRAINT "UQ_payment_webhook_events_gateway_event" UNIQUE ("gateway", "eventId")
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_payment_webhook_events_order" ON "payment_webhook_events" ("gatewayOrderId")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_payment_webhook_events_order"`);
    await queryRunner.query(
      `ALTER TABLE "payment_webhook_events" DROP CONSTRAINT "UQ_payment_webhook_events_gateway_event"`,
    );
    await queryRunner.query(`DROP TABLE "payment_webhook_events"`);
  }
}
