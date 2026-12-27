import { CacheService } from '@modules/cache/cache.service';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { OperatorCircleRepository } from '@modules/database/repositories/operator-circle.repository';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ClientError } from '@shared/errors/client/client.error';
import { planCacheKey, planCategoriesCacheKey } from '@shared/helpers/operatorHelper';
import { Repository } from 'typeorm';
import { PLANS_CACHE_TTL_SECONDS, PlansSyncService } from './plans-sync.service';

@Injectable()
export class PlansService {
  constructor(
    private readonly redlock: RedlockClient,
    private readonly cacheService: CacheService,
    private readonly monitor: MonitoringService,
    private readonly syncService: PlansSyncService,
    private readonly operatorCircleRepo: OperatorCircleRepository,
    @InjectRepository(MobilePlan) private readonly planRepo: Repository<MobilePlan>,
  ) {}

  async getPlans(operatorId: string, circleId: string): Promise<MobilePlan[]> {
    const cacheKey = planCacheKey(operatorId, circleId);

    const cached = await this.cacheService.getCache<MobilePlan[]>(cacheKey);
    if (cached) return cached;

    return this.loadPlans(operatorId, circleId);
  }

  protected async loadPlans(operatorId: string, circleId: string): Promise<MobilePlan[]> {
    const known = await this.planRepo.countBy({ operatorId, circleId });
    if (known > 0) return this.syncService.repopulateCache(operatorId, circleId);

    const combo = await this.operatorCircleRepo.findOne(operatorId, circleId);

    if (!combo) {
      throw new NotFoundException(`Invalid operator/circle: ${operatorId}/${circleId}`);
    }

    if (!this.syncService.isConfigured()) return [];
    await this.syncWithDistributedLock(combo);

    // Cached even when there is nothing to show, so a circle without plans costs one provider call, not one per visit.
    return (
      (await this.cacheService.getCache<MobilePlan[]>(planCacheKey(operatorId, circleId))) ??
      this.syncService.repopulateCache(operatorId, circleId)
    );
  }

  private async syncWithDistributedLock(combo: OperatorCircle) {
    const lockKey = `lock:sync:${combo.operatorId}:${combo.circleId}`;

    try {
      // TTL slightly longer than a typical sync - prevents duplicate syncs across pods/instance
      // Double-check inside lock, another pod - instance may have synced while we waited
      await this.redlock.using([lockKey], 30_000, async () => {
        const alreadySynced = await this.cacheService.getCache(planCacheKey(combo.operatorId, combo.circleId));
        if (alreadySynced) return;

        await this.syncService.syncOne(combo);
      });
    } catch (err) {
      // Another instance is fetching these plans (give it a moment), or the provider failed.
      this.monitor.warn(`Plans for ${combo.operatorId}/${combo.circleId} not fetched here`, {
        data: { reason: (err as Error)?.message },
      });
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  /** Drops the cached lists for an operator and circle, so the next visit reads current prices from Postgres. */
  forgetCached(operatorId: string, circleId: string): Promise<void> {
    return this.syncService.forgetCached(operatorId, circleId);
  }

  /** A plan that can be bought now, read from Postgres (never the cache): its price is what the wallet is charged. */
  async getPlanForSale(planId: string): Promise<MobilePlan> {
    const plan = await this.planRepo.findOne({ where: { id: planId } });
    if (!plan) {
      throw new NotFoundException(`Plan ${planId} not found`);
    }
    if (!plan.isActive || plan.hiddenAt) {
      await this.forgetCached(plan.operatorId, plan.circleId);
      throw new ClientError({
        context: PlansService.name,
        code: ErrorCodes.PLAN_UNAVAILABLE,
        httpCode: HttpStatus.CONFLICT,
        public: { message: 'This plan is no longer available. Choose another plan. You have not been charged.' },
      });
    }
    return plan;
  }

  // Returns grouped by category for UI tabs
  async getPlansByCategory(operatorId: string, circleId: string): Promise<Record<string, MobilePlan[]>> {
    const cacheKey = planCategoriesCacheKey(operatorId, circleId);

    const cached = await this.cacheService.getCache<Record<string, MobilePlan[]>>(cacheKey);
    if (cached) return cached;

    const plans = await this.getPlans(operatorId, circleId);

    const grouped = plans.reduce(
      (acc, plan) => {
        const cat = plan.planCategory ?? 'Other';
        if (!acc[cat]) acc[cat] = [];
        acc[cat].push(plan);
        return acc;
      },
      {} as Record<string, MobilePlan[]>,
    );

    await this.cacheService.setCache({
      key: cacheKey,
      data: grouped,
      expire: PLANS_CACHE_TTL_SECONDS,
    });

    return grouped;
  }
}
