import { ORDER_TRANSITIONS, ServiceOrder, ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { MAX_RETRIES, ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { ProviderStatsService } from '@modules/provider/provider-stats.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { ErrorCodes } from '@shared/constants/error-codes';
import {
  SERVICE_ORDER_PROCESS_EVENT,
  SERVICE_ORDER_SETTLED_EVENT,
  SERVICE_ORDER_SUCCEEDED_EVENT,
} from '@shared/constants/events';
import { DataSource, EntityManager } from 'typeorm';
import { ProviderStatus } from '../provider/interfaces/provider.interface';
import { ProviderFactory } from '../provider/provider.factory';
import { WalletService } from '../wallet/wallet.service';

export interface ServiceOrderProcessEvent {
  orderId: string;
}

const RETRY_BACKOFF_SECONDS = [15, 30, 45]; // 15s + 30s + 45s = 90s total window

/** Statuses an order can be finalized from. */
const OPEN_STATUSES: readonly ServiceOrderStatus[] = [ServiceOrderStatus.PROCESSING, ServiceOrderStatus.PENDING];

/**
 * Errors that retrying can never fix: the hold already ended the other way, or the ledger already has the entry.
 * The order is parked for a person instead of being retried (and the provider re-asked) every minute.
 */
const NEEDS_RECONCILIATION: readonly unknown[] = [
  ErrorCodes.HOLD_STATE_CONFLICT,
  ErrorCodes.LEDGER_INVARIANT_VIOLATION,
];
const needsReconciliation = (error: unknown) => NEEDS_RECONCILIATION.includes((error as { code?: unknown })?.code);

/** A manual settlement that would not be a clean, single settle of an open order. Nothing was changed. */
export class ManualSettleRefused extends Error {}

/**
 * A recharge may be settled by hand only once the system has stopped working on it: parked (retries used up), or
 * older than this. Younger, the first provider call may still be in flight; settling then could pay out a recharge the
 * provider is about to deliver, or debit one it is about to fail. Well past the 90 s automatic window.
 */
export const MANUAL_SETTLE_MIN_AGE_MINUTES = 10;

@Injectable()
export class ServiceOrderProcessor {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly walletService: WalletService,
    private readonly providerFactory: ProviderFactory,
    private readonly providerStats: ProviderStatsService,
    private readonly orderRepo: ServiceOrderRepository,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  @OnEvent(SERVICE_ORDER_PROCESS_EVENT, { async: true })
  async handle({ orderId }: ServiceOrderProcessEvent): Promise<void> {
    this.monitor.info(`Processing order ${orderId}`);

    const order = await this.orderRepo.findById(orderId);
    if (!order) {
      this.monitor.error(`Order not found: ${orderId}`);
      return;
    }

    // Guard: only process from INITIATED
    if (!ORDER_TRANSITIONS[order.status].includes(ServiceOrderStatus.PROCESSING)) {
      this.monitor.warn(`Order ${orderId} in ${order.status}, skipping`);
      return;
    }

    // The provider for new orders: switched on in the CMS, by priority, then recent success rate (Phase C).
    const provider = this.providerFactory.forNewOrder(order.serviceType, order.metadata?.providerCode);
    if (!provider) {
      // Every provider was switched off after this order was placed. It never reached one, so the money goes back at
      // once instead of waiting for the expiry sweep (I1). Safe if another instance claims it meanwhile.
      this.monitor.warn(`Order ${orderId} not sent: no recharge provider is switched on`);
      await this.failUnclaimed(orderId, 'This service is unavailable right now — nothing was paid, money returned');
      return;
    }

    // Claim the order in one conditional UPDATE: a duplicate event, or a second instance, finds it already
    // claimed and stops here, so the provider is called once. providerId is saved now, before the call, so
    // status checks know which provider to ask even if this process dies mid-call.
    const claimed = await this.orderRepo.transition(orderId, [ServiceOrderStatus.INITIATED], {
      status: ServiceOrderStatus.PROCESSING,
      providerId: provider.getId(),
    });
    if (!claimed) {
      this.monitor.warn(`Order ${orderId} already claimed, skipping`);
      return;
    }

    let response;
    try {
      response = await provider.processRequest({
        orderId: order.id,
        targetIdentifier: order.targetIdentifier,
        amount: Number(order.amount),
        metadata: order.metadata,
      });
    } catch (err) {
      // Network / timeout — treat as PENDING, will retry
      this.monitor.error(`Provider call threw for ${orderId}`, err);
      await this.schedulePendingRetry(orderId, order.retryCount, 'Provider call failed');
      return;
    }

    // Always snapshot the raw response
    await this.orderRepo.update(orderId, {
      providerRaw: response.raw,
      ...(response.providerReferenceId && { providerReferenceId: response.providerReferenceId }),
    });

    if (response.status === ProviderStatus.SUCCESS) {
      await this.finalizeSuccess(orderId, response.providerReferenceId);
    } else if (response.status === ProviderStatus.PENDING) {
      await this.schedulePendingRetry(orderId, order.retryCount, response.message);
    } else {
      await this.finalizeFailed(orderId, response.message);
    }
  }

  /** Confirms the hold and marks the order SUCCESS in one transaction. Safe to call again for the same order. */
  async finalizeSuccess(orderId: string, providerReferenceId?: string): Promise<void> {
    await this.finalize(orderId, ServiceOrderStatus.SUCCESS, (order, manager) =>
      this.applySuccess(order, providerReferenceId, manager).then((r) => r.moved),
    );
  }

  /** Releases the hold and marks the order FAILED in one transaction. Safe to call again for the same order. */
  async finalizeFailed(orderId: string, reason: string): Promise<void> {
    await this.finalize(orderId, ServiceOrderStatus.FAILED, (order, manager) =>
      this.applyFailure(order, reason, manager).then((r) => r.moved),
    );
  }

  /**
   * Back office BO3.4: settles an open order on a person's decision (after a second person approved it), inside the
   * caller's transaction so the money-action row, the wallet change, the order status, the audit row and the owner
   * alert commit together. Same steps and lock order as `finalize` (wallet row, then order row).
   *
   * Moves money exactly once or not at all: anything other than a clean settle of a PROCESSING/PENDING order throws
   * ManualSettleRefused, and the caller's transaction rolls back (the hold-ledger idempotency keys and the conditional
   * order update are the guards). Provider stats are not touched: this is not the provider's answer.
   */
  async settleManually(
    orderId: string,
    target: ServiceOrderStatus.SUCCESS | ServiceOrderStatus.FAILED,
    input: { reason: string; providerReferenceId?: string },
    manager: EntityManager,
  ): Promise<{ previousStatus: ServiceOrderStatus; holdApplied: boolean }> {
    const order = await manager.findOneBy(ServiceOrder, { id: orderId });
    if (!order) throw new ManualSettleRefused('The recharge no longer exists.');
    if (!OPEN_STATUSES.includes(order.status)) {
      throw new ManualSettleRefused(`The recharge is already ${order.status}; nothing was changed.`);
    }
    const ageMs = Date.now() - order.createdAt.getTime(); // timestamptz: a true instant, no time-zone drift
    if (!order.needsReviewAt && ageMs < MANUAL_SETTLE_MIN_AGE_MINUTES * 60_000) {
      throw new ManualSettleRefused(
        `The system is still working on this recharge; it can be settled by hand once it is parked or ${MANUAL_SETTLE_MIN_AGE_MINUTES} minutes old.`,
      );
    }
    if (
      input.providerReferenceId &&
      order.providerReferenceId &&
      order.providerReferenceId !== input.providerReferenceId
    ) {
      throw new ManualSettleRefused('The recharge already has a different provider reference; nothing was changed.');
    }

    let outcome: { moved: boolean; holdApplied: boolean };
    try {
      outcome =
        target === ServiceOrderStatus.SUCCESS
          ? await this.applySuccess(order, input.providerReferenceId, manager)
          : await this.applyFailure(order, `Marked failed by staff: ${input.reason}`.slice(0, 500), manager);
    } catch (error) {
      if (!needsReconciliation(error)) throw error;
      throw new ManualSettleRefused(
        'The wallet hold for this recharge already ended the other way; nothing was changed. Reconcile it by hand.',
      );
    }
    if (!outcome.moved) {
      throw new ManualSettleRefused('The system settled this recharge at the same moment; nothing was changed.');
    }

    this.monitor.warn(`${order.serviceType} Order ${orderId} ${target} by manual settlement`, {
      context: ServiceOrderProcessor.name,
      data: { orderId },
    });
    return { previousStatus: order.status, holdApplied: outcome.holdApplied };
  }

  private async applySuccess(order: ServiceOrder, providerReferenceId: string | undefined, manager: EntityManager) {
    const hold = await this.walletService.confirmHold(
      order.transactionId,
      providerReferenceId,
      order.providerId,
      manager,
    );
    const moved = await this.orderRepo.transition(
      order.id,
      OPEN_STATUSES,
      {
        status: ServiceOrderStatus.SUCCESS,
        completedAt: new Date(),
        // A PENDING answer left "awaiting operator confirmation" here; a succeeded order has no failure (M12.18).
        // The provider's own messages stay in providerRaw.
        failureReason: null,
        ...(providerReferenceId && { providerReferenceId }),
      },
      manager,
    );
    return { moved, holdApplied: hold.applied };
  }

  private async applyFailure(order: ServiceOrder, reason: string, manager: EntityManager) {
    const hold = await this.walletService.releaseHold(order.transactionId, reason, manager);
    const moved = await this.orderRepo.transition(
      order.id,
      OPEN_STATUSES,
      { status: ServiceOrderStatus.FAILED, failureReason: reason },
      manager,
    );
    return { moved, holdApplied: hold.applied };
  }

  /**
   * The wallet change and the order status commit together, so a crash can no longer leave a confirmed hold on an
   * order that still looks open (which used to retry and fail every minute). `apply` returns false when the order
   * was already final; that is fine only if it already has the status we wanted.
   *
   * A HOLD_STATE_CONFLICT (or LEDGER_INVARIANT_VIOLATION) means the provider's answer contradicts how the hold already ended (for example success
   * after the funds were released). Nothing is changed; the order is parked with an alert for a person.
   */
  private async finalize(
    orderId: string,
    target: ServiceOrderStatus.SUCCESS | ServiceOrderStatus.FAILED,
    apply: (order: ServiceOrder, manager: EntityManager) => Promise<boolean>,
  ): Promise<void> {
    const order = await this.orderRepo.findById(orderId);
    if (!order) return;

    let moved: boolean;
    try {
      moved = await this.dataSource.transaction(async (manager) => {
        const changed = await apply(order, manager);
        if (!changed) {
          const current = await manager.findOneByOrFail(ServiceOrder, { id: orderId });
          if (current.status !== target) {
            throw Object.assign(new Error(`Order ${orderId} is already ${current.status}`), {
              code: ErrorCodes.HOLD_STATE_CONFLICT,
            });
          }
        }
        return changed;
      });
    } catch (error) {
      if (!needsReconciliation(error)) throw error;
      await this.parkConflict(orderId, target, (error as { code: number }).code);
      return;
    }

    if (!moved) return; // already finalized earlier: no second stats update
    if (target === ServiceOrderStatus.SUCCESS) this.eventEmitter.emit(SERVICE_ORDER_SUCCEEDED_EVENT, { orderId });
    this.eventEmitter.emit(SERVICE_ORDER_SETTLED_EVENT, { orderId });

    if (order.providerId) {
      if (target === ServiceOrderStatus.SUCCESS) await this.providerStats.recordSuccess(order.providerId);
      else await this.providerStats.recordFailure(order.providerId);
      await this.providerFactory.refreshLeader();
    }

    this.monitor.info(`${order.serviceType} Order ${orderId} ${target}`);
  }

  /**
   * Releases the hold of an order that was never claimed and marks it FAILED, in one transaction. Safe because the
   * claim (INITIATED → PROCESSING) is committed before any provider call: an order still INITIATED has never
   * reached a provider. The order update is conditional on INITIATED, so if `handle()` claims it at the same moment,
   * the release rolls back and the claimed order keeps its hold. Returns true when the order was failed here.
   */
  async failUnclaimed(orderId: string, reason: string): Promise<boolean> {
    const order = await this.orderRepo.findById(orderId);
    if (!order || order.status !== ServiceOrderStatus.INITIATED) return false;

    const claimedMeanwhile = new Error('claimed meanwhile');
    try {
      await this.dataSource.transaction(async (manager) => {
        await this.walletService.releaseHold(order.transactionId, reason, manager);
        const moved = await this.orderRepo.transition(
          orderId,
          [ServiceOrderStatus.INITIATED],
          { status: ServiceOrderStatus.FAILED, failureReason: reason },
          manager,
        );
        if (!moved) throw claimedMeanwhile;
      });
    } catch (error) {
      if (error === claimedMeanwhile) return false;
      if (!needsReconciliation(error)) throw error;
      await this.parkConflict(orderId, ServiceOrderStatus.FAILED, (error as { code: number }).code);
      return false;
    }

    this.eventEmitter.emit(SERVICE_ORDER_SETTLED_EVENT, { orderId });
    this.monitor.warn(`${order.serviceType} Order ${orderId} was never processed; hold released, order FAILED`, {
      context: ServiceOrderProcessor.name,
      data: { orderId },
    });
    return true;
  }

  /** Parked like the scheduler does it, so no cron touches it again. */
  private async parkConflict(orderId: string, attempted: ServiceOrderStatus, code: number): Promise<void> {
    const reason =
      code === ErrorCodes.HOLD_STATE_CONFLICT
        ? `Provider reported ${attempted}, but the wallet hold already ended the other way — needs manual reconciliation`
        : `Provider reported ${attempted}, but the wallet refused the step (ledger entry already exists, or the balance check failed) — needs manual reconciliation`;
    // Only while still open: a final order (settled by hand meanwhile) keeps its own failure reason.
    await this.orderRepo.updateIfOpen(orderId, {
      retryCount: MAX_RETRIES,
      needsReviewAt: new Date(),
      failureReason: reason,
    });
    this.monitor.error(`Order ${orderId} needs manual verification: ${reason}`, {
      context: ServiceOrderProcessor.name,
      data: { orderId },
    });
  }

  private async schedulePendingRetry(orderId: string, currentRetryCount: number, reason: string): Promise<void> {
    const backoffSeconds = RETRY_BACKOFF_SECONDS[Math.min(currentRetryCount, RETRY_BACKOFF_SECONDS.length - 1)];

    // Only from PROCESSING: while the provider call was in flight, the expiry sweep may already have finalized the
    // order, and an unconditional write would bring a SUCCESS or FAILED order back to PENDING.
    const moved = await this.orderRepo.transition(orderId, [ServiceOrderStatus.PROCESSING], {
      status: ServiceOrderStatus.PENDING,
      retryCount: currentRetryCount + 1,
      nextRetryAt: new Date(Date.now() + backoffSeconds * 1000),
      failureReason: reason, // stores last known reason, overwritten on next attempt
      needsReviewAt: null, // the sweep may have parked it while the provider was slow; now it can be polled
    });
    if (!moved) {
      this.monitor.warn(`Order ${orderId} is no longer PROCESSING, not rescheduling`);
      return;
    }

    this.monitor.info(`Order ${orderId} PENDING — retry in ${backoffSeconds}s`);
  }
}
