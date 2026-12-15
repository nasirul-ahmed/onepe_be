import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedOperatorCircle1779310316720 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const rows = [
      // JIO
      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'DELHI',
        circleName: 'Delhi',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 1 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'MUMBAI',
        circleName: 'Mumbai',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 2 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'ANDHRA_PRADESH',
        circleName: 'Andhra Pradesh',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 3 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'GUJARAT',
        circleName: 'Gujarat',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 4 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'KARNATAKA',
        circleName: 'Karnataka',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 5 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'KERALA',
        circleName: 'Kerala',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 6 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'MAHARASHTRA',
        circleName: 'Maharashtra',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 7 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'MADHYA_PRADESH',
        circleName: 'Madhya Pradesh',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 8 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'PUNJAB',
        circleName: 'Punjab',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 9 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'RAJASTHAN',
        circleName: 'Rajasthan',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 10 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'TAMIL_NADU',
        circleName: 'Tamil Nadu',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 11 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'WEST_BENGAL',
        circleName: 'West Bengal',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 12 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'UP_EAST',
        circleName: 'UP East',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 13 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'UP_WEST',
        circleName: 'UP West',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 14 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'HARYANA',
        circleName: 'Haryana',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 15 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'BIHAR',
        circleName: 'Bihar',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 16 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'ODISHA',
        circleName: 'Odisha',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 17 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'ASSAM',
        circleName: 'Assam',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 18 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'NORTH_EAST',
        circleName: 'North East',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 19 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'HIMACHAL',
        circleName: 'Himachal Pradesh',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 20 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'JAMMU',
        circleName: 'Jammu & Kashmir',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 21 } },
      },

      {
        operatorId: 'JIO',
        operatorName: 'Reliance Jio',
        circleId: 'KOLKATA',
        circleName: 'Kolkata',
        providerIds: { PLANS_API: { operatorId: 304, circleId: 22 } },
      },

      // AIRTEL (providerOperatorId: 301, same circleIds)
      ...[
        'DELHI',
        'MUMBAI',
        'ANDHRA_PRADESH',
        'GUJARAT',
        'KARNATAKA',
        'KERALA',
        'MAHARASHTRA',
        'MADHYA_PRADESH',
        'PUNJAB',
        'RAJASTHAN',
        'TAMIL_NADU',
        'WEST_BENGAL',
        'UP_EAST',
        'UP_WEST',
        'HARYANA',
        'BIHAR',
        'ODISHA',
        'ASSAM',
        'NORTH_EAST',
        'HIMACHAL',
        'JAMMU',
        'KOLKATA',
      ].map((circleId, i) => ({
        operatorId: 'AIRTEL',
        operatorName: 'Bharti Airtel',
        circleId,
        circleName: circleId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        providerIds: { PLANS_API: { operatorId: 301, circleId: i + 1 } },
      })),

      // VI (providerOperatorId: 338)
      ...[
        'DELHI',
        'MUMBAI',
        'ANDHRA_PRADESH',
        'GUJARAT',
        'KARNATAKA',
        'KERALA',
        'MAHARASHTRA',
        'MADHYA_PRADESH',
        'PUNJAB',
        'RAJASTHAN',
        'TAMIL_NADU',
        'WEST_BENGAL',
        'UP_EAST',
        'UP_WEST',
        'HARYANA',
        'BIHAR',
        'ODISHA',
        'ASSAM',
        'NORTH_EAST',
        'HIMACHAL',
        'JAMMU',
        'KOLKATA',
      ].map((circleId, i) => ({
        operatorId: 'VI',
        operatorName: 'Vodafone Idea',
        circleId,
        circleName: circleId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        providerIds: { PLANS_API: { operatorId: 338, circleId: i + 1 } },
      })),

      // BSNL (providerOperatorId: 302)
      ...[
        'DELHI',
        'MUMBAI',
        'ANDHRA_PRADESH',
        'GUJARAT',
        'KARNATAKA',
        'KERALA',
        'MAHARASHTRA',
        'MADHYA_PRADESH',
        'PUNJAB',
        'RAJASTHAN',
        'TAMIL_NADU',
        'WEST_BENGAL',
        'UP_EAST',
        'UP_WEST',
        'HARYANA',
        'BIHAR',
        'ODISHA',
        'ASSAM',
        'NORTH_EAST',
        'HIMACHAL',
        'JAMMU',
        'KOLKATA',
      ].map((circleId, i) => ({
        operatorId: 'BSNL',
        operatorName: 'BSNL',
        circleId,
        circleName: circleId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        providerIds: { PLANS_API: { operatorId: 302, circleId: i + 1 } },
      })),
    ];

    await queryRunner.manager
      .createQueryBuilder()
      .insert()
      .into('operator_circles')
      .values(rows)
      .orIgnore() // idempotent — safe to re-run
      .execute();
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM operator_circles`);
  }
}
