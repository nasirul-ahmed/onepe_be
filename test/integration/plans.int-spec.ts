import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { PlansSyncService } from '@modules/mobile-plans/plans-sync.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestApp } from './support/app';
import { authHeader, loginAs } from './support/auth';
import { clearRedisState, dataSourceOf, truncateAllTables } from './support/db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * M2: a fresh database, built only from migrations, can serve recharge plans with no external API keys,
 * and plan sync keeps our UUID ids (recharge orders reference plans by UUID).
 */
describe('Mobile plans on a freshly migrated database', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAllTables(app);
    await clearRedisState();
  });

  it('GET /plans returns the seeded Jio / Madhya Pradesh plans with UUID ids, cheapest first', async () => {
    const { accessToken } = await loginAs(app);

    const res = await app.inject({
      method: 'GET',
      url: '/plans?operatorId=JIO&circleId=MADHYA_PRADESH',
      headers: authHeader(accessToken),
    });

    expect(res.statusCode).toBe(200);
    const plans: Array<{ id: string; amount: string | number; operatorId: string; circleId: string }> = res.json();
    expect(plans).toHaveLength(7);
    for (const plan of plans) {
      expect(plan.id).toMatch(UUID);
      expect(plan).toMatchObject({ operatorId: 'JIO', circleId: 'MADHYA_PRADESH' });
    }
    const amounts = plans.map((p) => Number(p.amount)); // rupees, decimal(10,2)
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
  });

  it('GET /plans requires authentication', async () => {
    const res = await app.inject({ method: 'GET', url: '/plans?operatorId=JIO&circleId=MADHYA_PRADESH' });
    expect(res.statusCode).toBe(401);
  });

  describe('plan sync', () => {
    // A combo with no seeded plans, so this test owns every mobile_plans row it touches.
    const operatorId = 'AIRTEL';
    const circleId = 'DELHI';

    const providerPlan = (id: number, amount: number) => ({
      id,
      planName: `Airtel ${amount}`,
      amount,
      validity: '28 Days',
      dataBenefit: '2GB/day',
      planType: 1,
      planDescription: `Plan ${amount}`,
      isPopular: 0,
      planBenefitItemList: [],
    });

    afterEach(async () => {
      jest.restoreAllMocks();
      await dataSourceOf(app).query(`DELETE FROM mobile_plans WHERE "operatorId" = $1 AND "circleId" = $2`, [
        operatorId,
        circleId,
      ]);
    });

    it('stores the provider id separately, keeps UUID primary keys, and upserts on re-sync', async () => {
      const sync = app.get(PlansSyncService);
      const combo = await dataSourceOf(app).getRepository(OperatorCircle).findOneByOrFail({ operatorId, circleId });

      // The external plans API is the only thing stubbed: it is the outbound HTTP boundary.
      const fetchSpy = jest
        .spyOn(sync as unknown as { fetchPlansFromProvider: () => Promise<unknown[]> }, 'fetchPlansFromProvider')
        .mockResolvedValueOnce([providerPlan(101, 199), providerPlan(102, 299)])
        .mockResolvedValueOnce([providerPlan(101, 209), providerPlan(102, 299)]);

      await sync.syncOne(combo);
      const first = await dataSourceOf(app)
        .getRepository(MobilePlan)
        .find({ where: { operatorId, circleId }, order: { providerPlanId: 'ASC' } });

      expect(first.map((p) => p.providerPlanId)).toEqual(['101', '102']);
      for (const plan of first) expect(plan.id).toMatch(UUID);

      await sync.syncOne(combo); // provider changed plan 101's price
      const second = await dataSourceOf(app)
        .getRepository(MobilePlan)
        .find({ where: { operatorId, circleId }, order: { providerPlanId: 'ASC' } });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(second).toHaveLength(2); // updated in place, no duplicates
      expect(second.map((p) => p.id)).toEqual(first.map((p) => p.id)); // ids are stable across syncs
      expect(Number(second[0].amount)).toBe(209);
    });
  });
});
