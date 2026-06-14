import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { MonitoringService } from '@monitoring';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { ProviderStatus } from '../provider/interfaces/provider.interface';
import { ProviderFactory } from '../provider/provider.factory';
import { ServiceOrderProcessor } from './service-order.processor';

const EXPIRY_MS = 90_000;
const LOCK_TTL_MS = 55_000; // just under 1 minute, matches cron interval

@Injectable()
export class ServiceOrderScheduler {
  private readonly logger = new Logger(ServiceOrderScheduler.name);

  constructor(
    private readonly monitor: MonitoringService,
    private readonly redlock: RedlockClient,
    private readonly providerFactory: ProviderFactory,
    private readonly processor: ServiceOrderProcessor,
    @InjectRepository(ServiceOrderRepository) private readonly orderRepo: ServiceOrderRepository,
  ) {}

  @Cron(CronExpression.EVERY_30_SECONDS)
  async pollPendingOrders(): Promise<void> {
    const orders = await this.orderRepo.findPendingDue(50);

    if (orders.length === 0) return;

    this.logger.log(`Polling ${orders.length} pending orders`);

    await Promise.allSettled(orders.map((order) => this.pollOne(order.id)));
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async expireStaleOrders(): Promise<void> {
    const before = new Date(Date.now() - EXPIRY_MS);
    const stale = await this.orderRepo.findStaleOrders(before);

    if (stale.length === 0) return;

    this.monitor.warn(`Expiring ${stale.length} stale orders`);

    await Promise.allSettled(
      stale.map((o) => this.processor.finalizeFailed(o.id, 'Order expired — no provider confirmation within 90s')),
    );
  }

  private async pollOne(orderId: string): Promise<void> {
    // Distributed lock — prevents double-processing if cron overlaps
    const lockKey = `lock:order:${orderId}`;
    const acquired = await this.redlock.lock(lockKey, LOCK_TTL_MS);

    if (!acquired) {
      this.logger.debug(`Order ${orderId} locked by another instance, skipping`);
      return;
    }

    try {
      const order = await this.orderRepo.findById(orderId);
      if (!order || !order.providerReferenceId) return;

      const provider = this.providerFactory.resolve(order.metadata?.operatorId);

      const response = await provider.checkStatus({
        orderId: order.id,
        providerReferenceId: order.providerReferenceId,
      });

      // save updated raw response
      await this.orderRepo.update(orderId, { providerRaw: response.raw });

      if (response.status === ProviderStatus.SUCCESS) {
        await this.processor.finalizeSuccess(orderId, response.providerReferenceId);
      } else if (response.status === ProviderStatus.FAILED) {
        await this.processor.finalizeFailed(orderId, response.message);
      } else {
        // Still pending — reschedule with incremented retry count
        await this.orderRepo.update(orderId, {
          retryCount: order.retryCount + 1,
          nextRetryAt: new Date(Date.now() + 60_000),
        });
      }
    } finally {
      await this.redlock.unlock(acquired);
    }
  }
}
