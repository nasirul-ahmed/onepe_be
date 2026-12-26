import { ServiceOrder, ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { MAX_RETRIES, ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { MonitoringService } from '@monitoring';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { IServiceProvider, ProviderStatus } from '../provider/interfaces/provider.interface';
import { ProviderFactory } from '../provider/provider.factory';
import { ServiceOrderProcessor } from './service-order.processor';

const EXPIRY_MS = 90_000;
const LOCK_TTL_MS = 55_000; // just under 1 minute, matches cron interval
const SWEEP_BATCH = 50;
/** States whose outcome is still open; anything else has been finalized and must not be touched again. */
const OPEN_STATUSES: readonly ServiceOrderStatus[] = [ServiceOrderStatus.PENDING, ServiceOrderStatus.PROCESSING];

@Injectable()
export class ServiceOrderScheduler {
  private readonly logger = new Logger(ServiceOrderScheduler.name);

  constructor(
    private readonly monitor: MonitoringService,
    private readonly redlock: RedlockClient,
    private readonly providerFactory: ProviderFactory,
    private readonly processor: ServiceOrderProcessor,
    // A plain Nest provider, injected by class. @InjectRepository(ServiceOrderRepository) resolved to a generic
    // TypeORM Repository without findPendingDue/findStaleOrders, so both crons threw on every run.
    private readonly orderRepo: ServiceOrderRepository,
  ) {}

  @Cron(CronExpression.EVERY_30_SECONDS)
  async pollPendingOrders(): Promise<void> {
    const orders = await this.orderRepo.findPendingDue(SWEEP_BATCH);

    if (orders.length === 0) return;

    this.logger.log(`Polling ${orders.length} pending orders`);

    this.reportFailures('poll', orders, await Promise.allSettled(orders.map((order) => this.pollOne(order.id))));
  }

  /**
   * Last chance to resolve an order that has outlived its retry window.
   *
   * Elapsed time is not an outcome: the provider may still have delivered the recharge. So this asks the
   * provider once more and only finalizes on a definite answer. Anything else leaves the hold in place
   * and parks the order at the retry ceiling for a human to reconcile — releasing the funds here is what
   * would hand out a free recharge when the provider later reports success.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async expireStaleOrders(): Promise<void> {
    const before = new Date(Date.now() - EXPIRY_MS);

    // Saved but never claimed (crash or lost event between commit and processing): never reached a provider, so
    // the money goes back. Claimed orders are below: they did reach a provider and must be asked first.
    const unclaimed = await this.orderRepo.findUnclaimedOrders(EXPIRY_MS, SWEEP_BATCH);
    if (unclaimed.length > 0) {
      this.monitor.warn(`Failing ${unclaimed.length} orders that were never processed`);
      this.reportFailures(
        'unclaimed',
        unclaimed,
        await Promise.allSettled(unclaimed.map((order) => this.failUnclaimedOne(order.id))),
      );
    }

    const stale = await this.orderRepo.findStaleOrders(before, SWEEP_BATCH);

    if (stale.length === 0) return;

    this.monitor.warn(`Resolving ${stale.length} stale orders`);

    this.reportFailures(
      'expiry',
      stale,
      await Promise.allSettled(stale.map((order) => this.resolveStaleOne(order.id))),
    );
  }

  /**
   * Back office BO3.3: ask the provider about one open order now, on a CMS user's request, parked orders included.
   * Same lock, provider and settle path as the crons, so a definite answer settles it exactly as a poll would; any
   * other answer changes nothing (no retry bump, no parking). Returns null when the order is locked by a cron
   * right now. The provider call happens outside any transaction.
   */
  async checkNow(
    orderId: string,
  ): Promise<{ answer: 'success' | 'failed' | 'pending' | 'unknown'; message: string } | null> {
    const lock = await this.acquireOrderLock(orderId);
    if (!lock) return null;
    try {
      const order = await this.orderRepo.findById(orderId);
      if (!order || !OPEN_STATUSES.includes(order.status)) {
        return {
          answer: 'unknown',
          message: `The recharge is ${order?.status ?? 'missing'}; there is nothing to check.`,
        };
      }
      const status = await this.queryProviderStatus(order);
      if (!status) {
        return {
          answer: 'unknown',
          message: order.providerReferenceId
            ? 'The provider could not be asked (not registered, or the status call failed).'
            : 'The provider never gave a reference for this recharge, so it cannot be looked up.',
        };
      }
      await this.orderRepo.updateIfOpen(orderId, { providerRaw: status.raw });
      if (status.status === ProviderStatus.SUCCESS) {
        await this.processor.finalizeSuccess(orderId, status.providerReferenceId);
        return { answer: 'success', message: status.message || 'Provider reports success.' };
      }
      if (status.status === ProviderStatus.FAILED) {
        await this.processor.finalizeFailed(orderId, status.message || 'Provider reported failure');
        return { answer: 'failed', message: status.message || 'Provider reports failure.' };
      }
      return { answer: 'pending', message: status.message || 'Provider still reports pending.' };
    } finally {
      await this.redlock.unlock(lock);
    }
  }

  /** allSettled swallows rejections; a finalize that keeps failing must at least be visible in the logs. */
  private reportFailures(sweep: string, orders: { id: string }[], results: PromiseSettledResult<void>[]): void {
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        this.monitor.error(`Order ${orders[i].id}: ${sweep} sweep failed`, {
          context: ServiceOrderScheduler.name,
          error: result.reason,
        });
      }
    });
  }

  private async failUnclaimedOne(orderId: string): Promise<void> {
    const lock = await this.acquireOrderLock(orderId);
    if (!lock) return;
    try {
      await this.processor.failUnclaimed(orderId, 'Not processed in time — no recharge was attempted, money returned');
    } finally {
      await this.redlock.unlock(lock);
    }
  }

  private async resolveStaleOne(orderId: string): Promise<void> {
    // Same lock key as pollOne: the two crons must never finalize the same order concurrently, and with
    // pm2 cluster mode every instance runs every cron.
    const lock = await this.acquireOrderLock(orderId);

    if (!lock) return;

    try {
      const order = await this.orderRepo.findById(orderId);

      // Re-read under the lock: another cron or instance may have finalized or parked it since the sweep query.
      if (!order || !OPEN_STATUSES.includes(order.status) || order.retryCount >= MAX_RETRIES) return;

      const status = await this.queryProviderStatus(order);

      if (status?.status === ProviderStatus.SUCCESS) {
        await this.processor.finalizeSuccess(orderId, status.providerReferenceId);
        return;
      }

      if (status?.status === ProviderStatus.FAILED) {
        await this.processor.finalizeFailed(orderId, status.message || 'Provider reported failure');
        return;
      }

      await this.parkForVerification(orderId, status === null);
    } finally {
      await this.redlock.unlock(lock);
    }
  }

  /**
   * Unknown outcome. The hold stays, the order stays PENDING, and `retryCount` is pushed to the ceiling
   * so neither cron picks it up again. This needs an operator or a reconciliation job to clear.
   */
  private async parkForVerification(
    orderId: string,
    providerUnreachable: boolean,
    reason = providerUnreachable
      ? 'Provider status unavailable (no reference, or status check failed) — outcome unknown, funds still held'
      : 'Provider still reports pending after all retries — outcome unknown, funds still held',
  ): Promise<void> {
    await this.orderRepo.update(orderId, {
      retryCount: MAX_RETRIES,
      failureReason: reason,
    });

    this.monitor.error(`Order ${orderId} needs manual verification: ${reason}`, {
      context: ServiceOrderScheduler.name,
      data: { orderId },
    });
  }

  /** Returns null when the provider could not be asked at all (no reference id, or the call threw). */
  private async queryProviderStatus(order: ServiceOrder) {
    if (!order.providerReferenceId) return null;
    const provider = this.statusProviderFor(order);
    if (!provider) return null;

    try {
      return await provider.checkStatus({ orderId: order.id, providerReferenceId: order.providerReferenceId });
    } catch (error) {
      this.monitor.error(`Status check failed for order ${order.id}`, { context: ServiceOrderScheduler.name, error });
      return null;
    }
  }

  /**
   * The provider that took the order, never a stand-in: null (and the caller parks the order) when it is no longer
   * registered. Orders created before M9 have no providerId; for those the current leader is the only option.
   */
  private statusProviderFor(order: ServiceOrder): IServiceProvider | null {
    if (!order.providerId) return this.providerFactory.resolve();
    const provider = this.providerFactory.find(order.providerId);
    if (!provider) {
      this.monitor.error(`Order ${order.id}: provider ${order.providerId} is not registered`, {
        context: ServiceOrderScheduler.name,
      });
    }
    return provider ?? null;
  }

  private async acquireOrderLock(orderId: string) {
    try {
      return await this.redlock.lock(`lock:order:${orderId}`, LOCK_TTL_MS);
    } catch {
      // Held by another instance or another cron in this one; it will be picked up on the next sweep.
      this.logger.debug(`Order ${orderId} locked elsewhere, skipping`);
      return null;
    }
  }

  private async pollOne(orderId: string): Promise<void> {
    // Distributed lock — prevents double-processing if cron overlaps
    const acquired = await this.acquireOrderLock(orderId);

    if (!acquired) return;

    try {
      const order = await this.orderRepo.findById(orderId);
      // Re-read under the lock: skip anything finalized or parked since the sweep query.
      if (
        !order ||
        order.status !== ServiceOrderStatus.PENDING ||
        order.retryCount >= MAX_RETRIES ||
        !order.providerReferenceId
      ) {
        return;
      }

      const provider = this.statusProviderFor(order);
      if (!provider) {
        await this.parkForVerification(
          orderId,
          true,
          `Provider ${order.providerId} that took this order is not registered — outcome unknown, funds still held`,
        );
        return;
      }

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
      } else if (order.retryCount + 1 >= MAX_RETRIES) {
        // Out of retries and still pending: park with an alert. A bare retryCount bump to the ceiling would take
        // the order out of both sweeps silently, leaving the funds held with nobody told.
        await this.parkForVerification(orderId, false);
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
