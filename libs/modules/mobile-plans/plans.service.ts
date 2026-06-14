import { CacheService } from '@modules/cache/cache.service';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { OperatorCircle } from '@modules/database/entities/operator-circle.entity';
import { OperatorCircleRepository } from '@modules/database/repositories/operator-circle.repository';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { MonitoringService } from '@monitoring';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { planCacheKey } from '@shared/helpers/operatorHelper';
import { Repository } from 'typeorm';
import { PlansSyncService } from './plans-sync.service';

@Injectable()
export class PlansService {
  private readonly CACHE_TTL_SECONDS = 35 * 24 * 60 * 60; // 35 days
  private syncingInProgress = new Map<string, Promise<MobilePlan[]>>();

  constructor(
    private readonly redlock: RedlockClient,
    private readonly cacheService: CacheService,
    private readonly monitor: MonitoringService,
    private readonly syncService: PlansSyncService,
    private readonly operatorCircleRepo: OperatorCircleRepository,
    @InjectRepository(MobilePlan) private readonly planRepo: Repository<MobilePlan>,
  ) {}

  async getPlans(operatorId: string, circleId: string): Promise<MobilePlan[]> {
    // const cacheKey = planCacheKey(operatorId, circleId);

    // const cached = await this.cacheService.getCache<MobilePlan[]>(cacheKey);
    // if (cached) return cached;

    // const lockKey = `syncing:${operatorId}:${circleId}`;
    // const inFlight = this.syncingInProgress.get(lockKey);
    // if (inFlight) return inFlight;

    // const promise = this.loadPlans(operatorId, circleId);
    // this.syncingInProgress.set(lockKey, promise);

    // try {
    //   return await promise;
    // } finally {
    //   // Clean up (success or failure)
    //   this.syncingInProgress.delete(lockKey);
    // }

    const cacheKey = planCacheKey(operatorId, circleId);

    const cached = await this.cacheService.getCache<MobilePlan[]>(cacheKey);
    if (cached) return cached;

    return this.loadPlans(operatorId, circleId);
  }

  protected async loadPlans(operatorId: string, circleId: string): Promise<MobilePlan[]> {
    // this.monitor.info('Loading Plans');
    let plans = await this.planRepo.find({
      where: { operatorId, circleId },
      order: { amount: 'ASC' },
    });

    if (plans.length > 0) {
      await this.syncService.repopulateCache(operatorId, circleId);
      return plans;
    }

    // const combo = OPERATOR_CIRCLE_MAP.find((e) => e.operatorId === operatorId && e.circleId === circleId);
    const combo = await this.operatorCircleRepo.findOne(operatorId, circleId);

    if (!combo) {
      throw new NotFoundException(`Invalid operator/circle: ${operatorId}/${circleId}`);
    }

    await this.syncWithDistributedLock(combo);

    // After sync, read from cache — syncOne already populated it
    // No second DB read needed
    return (await this.cacheService.getCache<MobilePlan[]>(planCacheKey(operatorId, circleId))) ?? [];
  }

  private async syncWithDistributedLock(combo: OperatorCircle) {
    const lockKey = `lock:sync:${combo.operatorId}:${combo.circleId}`;
    const cacheKey = planCacheKey(combo.operatorId, combo.circleId);

    try {
      // TTL slightly longer than a typical sync - prevents duplicate syncs across pods/instance
      // Double-check inside lock, another pod - instance may have synced while we waited
      await this.redlock.using([lockKey], 30_000, async () => {
        const alreadySynced = await this.cacheService.getCache(planCacheKey(combo.operatorId, combo.circleId));
        if (alreadySynced) return;

        await this.syncService.syncOne(combo);
      });
    } catch (err) {
      // Lock acquisition failed (another pod holds it) wait and read from cache
      // this.waitForCache(cacheKey);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  private async waitForCache(cacheKey: string, intervalMs = 500, maxWaitMs = 15_000): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, intervalMs));
      const ready = await this.cacheService.getCache(cacheKey);
      if (ready) return;
    }
  }

  async getPlanById(planId: string): Promise<MobilePlan> {
    const plan = await this.planRepo.findOne({ where: { id: planId } });
    if (!plan) {
      throw new NotFoundException(`Plan ${planId} not found`);
    }
    return plan;
  }

  protected async validatePlan(planId: string, operatorId: string, circleId: string, amount: number): Promise<boolean> {
    const plan = await this.planRepo.findOne({
      where: { id: planId, operatorId, circleId },
      select: ['amount'],
    });

    if (!plan) return false;
    if (Number(plan.amount) !== amount) return false;

    return true;
  }

  // Returns grouped by category for UI tabs
  async getPlansByCategory(operatorId: string, circleId: string): Promise<Record<string, MobilePlan[]>> {
    const cacheKey = `plans:categories:${operatorId}:${circleId}`;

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
      expire: this.CACHE_TTL_SECONDS,
    });

    return grouped;
  }
}
