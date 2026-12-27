import { IntegrationsConfigService } from '@configuration/integrations';
import { HttpRequest, HttpRequestOptions, IHttpRequestOptions, IHttpResponse, MethodsEnum } from '@http-request';
import { CacheService } from '@modules/cache/cache.service';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { OperatorCircleRepository } from '@modules/database/repositories/operator-circle.repository';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { planCacheKey, planCategoriesCacheKey } from '@shared/helpers/operatorHelper';
import { timer } from '@shared/helpers/utils';
import { In, IsNull, Not, Repository } from 'typeorm';

/** A little over a day: the nightly sync refreshes it, and a price edited by hand shows up by the next day at worst. */
export const PLANS_CACHE_TTL_SECONDS = 26 * 60 * 60;
/** mobile_plans.amount is decimal(10,2); no real plan comes near this. */
const MAX_PLAN_RUPEES = 100_000;

@Injectable()
export class PlansSyncService {
  private readonly RATE_LIMIT_MS = 2000; // 2 seconds between calls

  constructor(
    private readonly monitor: MonitoringService,
    private readonly cacheService: CacheService,
    private readonly operatorCircleRepo: OperatorCircleRepository,
    @InjectRepository(MobilePlan) private readonly planRepo: Repository<MobilePlan>,
    private readonly integrations: IntegrationsConfigService,
  ) {}

  protected async requestJson<Body, Response>(input: {
    httpRequestOptions: IHttpRequestOptions<Body>;
  }): Promise<IHttpResponse<Response>> {
    const { httpRequestOptions } = input;

    httpRequestOptions.addHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });

    return HttpRequest.execute<Body, Response>(httpRequestOptions);
  }

  /** Whether the external plans API is configured. Without it the app shows only the plans already in the database. */
  isConfigured(): boolean {
    const { url, key } = this.integrations.plansApi;
    return Boolean(url && key);
  }

  async syncAllPlans(): Promise<{ success: number; failed: number }> {
    const combinations = await this.operatorCircleRepo.findAllActive();
    let success = 0;
    let failed = 0;

    this.monitor.info(`Starting sync for ${combinations.length} operator-circle combinations`);

    for (const combo of combinations) {
      try {
        await this.syncOne(combo);
        success++;
        await timer(this.RATE_LIMIT_MS);
      } catch (error) {
        failed++;
        this.monitor.error(`Failed to sync ${combo.operatorId}/${combo.circleId}`, {
          error,
        });
      }
    }

    this.monitor.info(`Sync complete: ${success} succeeded, ${failed} failed`);
    return { success, failed };
  }

  /** One operator and circle by our codes. Throws when the provider doesn't answer properly. */
  async syncByCode(operatorId: string, circleId: string): Promise<number> {
    const combo = await this.operatorCircleRepo.findOne(operatorId, circleId);
    if (!combo) throw new Error(`Unknown operator/circle ${operatorId}/${circleId}`);
    return this.syncOne(combo);
  }

  /**
   * One provider call. Its answer becomes the plans on sale: listed plans are added or updated, and plans it no longer
   * lists (the seeded sample plans included) are withdrawn. An empty or failed answer changes nothing: it is far more
   * likely a provider fault than an operator without plans. Returns how many plans were stored.
   */
  async syncOne(combo: OperatorCircle): Promise<number> {
    const providerIds = combo.providerIds['PLANS_API'];

    if (!providerIds) {
      this.monitor.warn(`No PLANS_API config for ${combo.operatorId}/${combo.circleId}`);
      return 0;
    }

    const rawPlans = await this.fetchPlansFromProvider({
      providerOperatorId: providerIds.operatorId, // number — what the API expects
      providerCircleId: providerIds.circleId, // number — what the API expects
    });

    const plans = this.usablePlans(rawPlans, combo);
    if (!plans.length) {
      this.monitor.warn(`No plans for ${combo.operatorId}/${combo.circleId}`);
      return 0;
    }

    await this.planRepo.manager.transaction(async (m) => {
      const repo = m.getRepository(MobilePlan);
      await repo
        .createQueryBuilder()
        .insert()
        .into(MobilePlan)
        .values(plans)
        .orUpdate(
          [
            'amount',
            'validity',
            'validityInDays',
            'data',
            'planName',
            'description',
            'isPopular',
            'benefits',
            'isActive',
            'syncedAt',
          ],
          // Conflict on the provider's id, never on our UUID primary key (see MobilePlan.providerPlanId).
          ['operatorId', 'circleId', 'providerPlanId'],
          { skipUpdateIfNoValuesChanged: true },
        )
        .execute();

      const scope = { operatorId: combo.operatorId, circleId: combo.circleId, isActive: true };
      await repo.update(
        { ...scope, providerPlanId: Not(In(plans.map((plan) => plan.providerPlanId))) },
        { isActive: false },
      );
      await repo.update({ ...scope, providerPlanId: IsNull() }, { isActive: false });
    });

    await this.repopulateCache(combo.operatorId, combo.circleId);
    this.monitor.info(`Synced ${plans.length} plans for ${combo.operatorId}/${combo.circleId}`);
    return plans.length;
  }

  /** Rows we can sell: an id and a sensible price, each id once (a repeated id would break the upsert). */
  private usablePlans(rawPlans: any[], combo: OperatorCircle): Partial<MobilePlan>[] {
    const byId = new Map<string, Partial<MobilePlan>>();
    for (const raw of rawPlans) {
      const price = Number(raw?.amount);
      if (raw?.id == null || !(price > 0) || price > MAX_PLAN_RUPEES) {
        this.monitor.warn('Plan skipped: no id or no valid price', { data: { id: raw?.id, amount: raw?.amount } });
        continue;
      }
      byId.set(String(raw.id), this.normalizePlan(raw, combo));
    }
    return [...byId.values()];
  }

  private async fetchPlansFromProvider(input: {
    providerOperatorId: number;
    providerCircleId: number;
  }): Promise<any[]> {
    const options = new HttpRequestOptions({
      url: this.integrations.plansApi.url,
      method: MethodsEnum.GET,
    });

    options.addParams({
      operatorId: input.providerOperatorId,
      circleId: input.providerCircleId,
      api_key: this.integrations.plansApi.key,
    });

    const res = await this.requestJson<any, any>({ httpRequestOptions: options });

    if (!res.success || !Array.isArray(res.body?.plans)) {
      // Status only: the error object carries the request URL, and with it the API key.
      throw new Error(`Plans provider answered with status ${res.status ?? 'none'} and no plan list`);
    }
    return res.body.plans;
  }

  private normalizePlan(raw: any, combo: { operatorId: string; circleId: string }): Partial<MobilePlan> {
    const mapped = {
      providerPlanId: String(raw.id),
      operatorId: combo.operatorId,
      circleId: combo.circleId,
      planName: raw.planName,
      amount: raw.amount,
      validity: raw.validity,
      data: raw.dataBenefit,
      planCategory: this.resolvePlanCategory(raw.planType),
      description: raw.planDescription,
      isPopular: raw.isPopular === 1,
      isActive: true,
      benefits: raw.planBenefitItemList,
      syncedAt: new Date(),
    };

    return {
      ...mapped,
      metadata: new Proxy(raw, {
        get: (target, prop) => (prop in mapped ? undefined : target[prop as string]),
        has: (target, prop) => !(prop in mapped) && prop in target,
        ownKeys: (target) => Reflect.ownKeys(target).filter((key) => !(key in mapped)),
      }),
    };
  }

  /** Caches the plans on sale now and returns them. The grouped copy is dropped, so it can't keep old prices. */
  async repopulateCache(operatorId: string, circleId: string): Promise<MobilePlan[]> {
    const plans = await this.planRepo.find({
      where: { operatorId, circleId, isActive: true, hiddenAt: IsNull() },
      order: { amount: 'ASC' },
    });
    await this.cacheService.setCache({
      key: planCacheKey(operatorId, circleId),
      data: plans,
      expire: PLANS_CACHE_TTL_SECONDS,
    });
    await this.cacheService.delCache(planCategoriesCacheKey(operatorId, circleId));
    return plans;
  }

  async forgetCached(operatorId: string, circleId: string): Promise<void> {
    await this.cacheService.delCache(planCacheKey(operatorId, circleId));
    await this.cacheService.delCache(planCategoriesCacheKey(operatorId, circleId));
  }

  private resolvePlanCategory(planType: number): string {
    const map: Record<number, string> = {
      1: 'All Plans',
      2: 'Full Talktime',
      3: 'Topup',
      9: 'Data',
      17: 'Special Offer',
      18: '4G',
      19: 'Monthly',
      20: '3 Month',
      22: 'Annual',
      24: 'Popular',
      30: 'Made For You',
      45: 'Data Addon',
      46: 'International',
      48: 'Popular (JIO)',
    };
    return map[planType] ?? 'Other';
  }
}
