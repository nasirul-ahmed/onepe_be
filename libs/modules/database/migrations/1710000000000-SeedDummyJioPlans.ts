import { MigrationInterface, QueryRunner } from "typeorm";

export class SeedDummyJioPlans1710000000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.manager
      .createQueryBuilder()
      .insert()
      .into("mobile_plans")
      .values([
        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹239 Plan",
          planType: "prepaid",

          amount: 239,

          validity: "28 Days",
          validityInDays: 28,

          data: "1.5GB/day",

          benefits: {
            unlimitedCalls: true,
            sms: "100 SMS/day",
            streamingApps: ["JioCinema", "JioTV"],
          },

          description:
            "Unlimited 5G + 1.5GB/day + 100 SMS/day",

          planCategory: "Unlimited",

          isPopular: true,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },

        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹299 Plan",
          planType: "prepaid",

          amount: 299,

          validity: "28 Days",
          validityInDays: 28,

          data: "2GB/day",

          benefits: {
            unlimitedCalls: true,
            sms: "100 SMS/day",
            streamingApps: ["JioCinema"],
          },

          description:
            "Unlimited 5G + 2GB/day + JioCinema",

          planCategory: "Popular",

          isPopular: true,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },

        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹399 Plan",
          planType: "prepaid",

          amount: 399,

          validity: "56 Days",
          validityInDays: 56,

          data: "2.5GB/day",

          benefits: {
            unlimitedCalls: true,
            sms: "100 SMS/day",
            streamingApps: ["JioCinema", "JioTV"],
          },

          description:
            "Unlimited 5G + 2.5GB/day + OTT benefits",

          planCategory: "Entertainment",

          isPopular: false,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },

        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹719 Plan",
          planType: "prepaid",

          amount: 719,

          validity: "84 Days",
          validityInDays: 84,

          data: "2GB/day",

          benefits: {
            unlimitedCalls: true,
            sms: "100 SMS/day",
          },

          description:
            "Unlimited 5G + 2GB/day + 84 days validity",

          planCategory: "Long Validity",

          isPopular: true,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },

        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹1499 Annual Plan",
          planType: "prepaid",

          amount: 1499,

          validity: "336 Days",
          validityInDays: 336,

          data: "24GB",

          benefits: {
            unlimitedCalls: true,
            sms: "3600 SMS",
          },

          description:
            "Annual recharge with 24GB total data",

          planCategory: "Annual",

          isPopular: false,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },

        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹19 Data Pack",
          planType: "prepaid",

          amount: 19,

          validity: "1 Day",
          validityInDays: 1,

          data: "1GB",

          benefits: {},

          description: "1GB high speed data add-on",

          planCategory: "Data Add-on",

          isPopular: false,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },

        {
          operatorId: "JIO",
          circleId: "MADHYA_PRADESH",

          planName: "Jio ₹29 Data Pack",
          planType: "prepaid",

          amount: 29,

          validity: "2 Days",
          validityInDays: 2,

          data: "2GB",

          benefits: {},

          description: "2GB high speed data add-on",

          planCategory: "Data Add-on",

          isPopular: true,

          metadata: {
            providerOperatorId: 304,
            providerCircleId: 18,
            providerCode: "RJP",
          },

          syncedAt: new Date(),
        },
      ])
      .orIgnore()
      .execute();
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM mobile_plans
      WHERE "operatorId" = 'JIO'
      AND "circleId" = 'MADHYA_PRADESH'
    `);
  }
}