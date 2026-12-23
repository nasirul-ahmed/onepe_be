import { HttpRequest, HttpRequestOptions, IHttpRequestOptions, IHttpResponse, MethodsEnum } from '@http-request';
import { CacheService } from '@modules/cache/cache.service';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { OperatorCircleRepository } from '@modules/database/repositories/operator-circle.repository';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { planCacheKey } from '@shared/helpers/operatorHelper';
import { timer } from '@shared/helpers/utils';
import { Repository } from 'typeorm';

@Injectable()
export class PlansSyncService {
  private readonly CACHE_TTL_SECONDS = 35 * 24 * 60 * 60;
  private readonly RATE_LIMIT_MS = 2000; // 2 seconds between calls

  constructor(
    private readonly monitor: MonitoringService,
    private readonly cacheService: CacheService,
    private readonly operatorCircleRepo: OperatorCircleRepository,
    @InjectRepository(MobilePlan) private readonly planRepo: Repository<MobilePlan>,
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

  /**
   * Whether the external plans API is configured. Without it every sync call would go to an undefined URL.
   * Reads process.env like fetchPlansFromProvider below (existing debt: no typed config class for it yet).
   */
  isConfigured(): boolean {
    return Boolean(process.env.PLANS_API_URL && process.env.PLANS_API_KEY);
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

  async syncOne(combo: OperatorCircle): Promise<void> {
    const providerIds = combo.providerIds['PLANS_API'];

    if (!providerIds) {
      this.monitor.warn(`No PLANS_API config for ${combo.operatorId}/${combo.circleId}`);
      return;
    }

    const rawPlans = await this.fetchPlansFromProvider({
      providerOperatorId: providerIds.operatorId, // number — what the API expects
      providerCircleId: providerIds.circleId, // number — what the API expects
    });

    if (!rawPlans.length) {
      this.monitor.warn(`No plans for ${combo.operatorId}/${combo.circleId}`);
      return;
    }

    const plans = rawPlans.map((plan) => this.normalizePlan(plan, combo));
    await this.planRepo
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
          'syncedAt',
        ],
        // Conflict on the provider's id, never on our UUID primary key (see MobilePlan.providerPlanId).
        ['operatorId', 'circleId', 'providerPlanId'],
        { skipUpdateIfNoValuesChanged: true },
      )
      .execute();

    await this.repopulateCache(combo.operatorId, combo.circleId);
    this.monitor.info(`Synced ${plans.length} plans for ${combo.operatorId}/${combo.circleId}`);
  }

  private async fetchPlansFromProvider(input: {
    providerOperatorId: number;
    providerCircleId: number;
  }): Promise<any[]> {
    const options = new HttpRequestOptions({
      url: process.env.PLANS_API_URL,
      method: MethodsEnum.GET,
    });

    options.addParams({
      operatorId: input.providerOperatorId,
      circleId: input.providerCircleId,
      api_key: process.env.PLANS_API_KEY,
    });

    const res = await this.requestJson<any, any>({ httpRequestOptions: options });

    return res.body?.plans || [];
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

  async repopulateCache(operatorId: string, circleId: string): Promise<void> {
    const plans = await this.planRepo.find({
      where: { operatorId, circleId },
      order: { amount: 'ASC' },
    });

    const key = planCacheKey(operatorId, circleId);
    await this.cacheService.setCache({ key, data: plans, expire: this.CACHE_TTL_SECONDS });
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
