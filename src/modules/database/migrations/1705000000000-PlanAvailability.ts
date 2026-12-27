import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M11.9: plans can be withdrawn by the plans provider (`isActive`) or hidden by staff (`hiddenAt`).
 *
 * Back-dated on purpose, like CreateMissingTables1700000000000: SeedDummyJioPlans1710000000000 inserts through the
 * MobilePlan entity, so on an empty database these columns must exist before it runs. On an existing database TypeORM
 * runs it with the other pending migrations, whatever its date.
 */
export class PlanAvailability1705000000000 implements MigrationInterface {
  name = 'PlanAvailability1705000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mobile_plans" ADD "isActive" boolean NOT NULL DEFAULT true`);
    await queryRunner.query(`ALTER TABLE "mobile_plans" ADD "hiddenAt" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mobile_plans" DROP COLUMN "hiddenAt"`);
    await queryRunner.query(`ALTER TABLE "mobile_plans" DROP COLUMN "isActive"`);
  }
}
