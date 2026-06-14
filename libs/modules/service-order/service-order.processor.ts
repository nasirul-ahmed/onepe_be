import { ORDER_TRANSITIONS, ServiceOrderStatus } from '@modules/database/entities/service-order.entity';
import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { ProviderStatsService } from '@modules/provider/provider-stats.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SERVICE_ORDER_PROCESS_EVENT } from '@shared/constants/events';
import { ProviderStatus } from '../provider/interfaces/provider.interface';
import { ProviderFactory } from '../provider/provider.factory';
import { WalletService } from '../wallet/wallet.service';

export interface ServiceOrderProcessEvent {
  orderId: string;
}

const RETRY_BACKOFF_SECONDS = [15, 30, 45]; // 15s + 30s + 45s = 90s total window

@Injectable()
export class ServiceOrderProcessor {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly walletService: WalletService,
    private readonly providerFactory: ProviderFactory,
    private readonly providerStats: ProviderStatsService,
    private readonly orderRepo: ServiceOrderRepository,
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

    await this.orderRepo.update(orderId, { status: ServiceOrderStatus.PROCESSING });

    // Get API Service Provider based on their succes rate. 
    // Or pass specific Provider ID to directly access them and use them.
    const provider = this.providerFactory.resolve(); 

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
      providerId: provider.getId(),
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

  // Called by processor AND scheduler — shared finalization
  async finalizeSuccess(orderId: string, providerReferenceId?: string): Promise<void> {
    const order = await this.orderRepo.findById(orderId);
    if (!order) return;

    // Atomic: deduct from wallet, clear hold
    await this.walletService.confirmHold(order.transactionId, providerReferenceId, order.providerId);

    await this.orderRepo.update(orderId, {
      status: ServiceOrderStatus.SUCCESS,
      completedAt: new Date(),
    });

    if (order.providerId) {
      await this.providerStats.recordSuccess(order.providerId);
      await this.providerFactory.refreshLeader();
    }

    this.monitor.info(`${order.serviceType} Order ${orderId} SUCCESS`);
  }

  async finalizeFailed(orderId: string, reason: string): Promise<void> {
    const order = await this.orderRepo.findById(orderId);
    if (!order) return;

    // Returns held funds back to available balance
    await this.walletService.releaseHold(order.transactionId, reason);

    await this.orderRepo.update(orderId, {
      status: ServiceOrderStatus.FAILED,
      failureReason: reason,
    });

    if (order.providerId) {
      await this.providerStats.recordFailure(order.providerId);
      await this.providerFactory.refreshLeader();
    }

    this.monitor.info(`${order.serviceType} Order ${orderId} FAILED: ${reason}`);
  }

  private async schedulePendingRetry(orderId: string, currentRetryCount: number, reason: string): Promise<void> {
    const backoffSeconds = RETRY_BACKOFF_SECONDS[Math.min(currentRetryCount, RETRY_BACKOFF_SECONDS.length - 1)];

    await this.orderRepo.update(orderId, {
      status: ServiceOrderStatus.PENDING,
      retryCount: currentRetryCount + 1,
      nextRetryAt: new Date(Date.now() + backoffSeconds * 1000),
      failureReason: reason, // stores last known reason, overwritten on next attempt
    });

    this.monitor.info(`Order ${orderId} PENDING — retry in ${backoffSeconds}s`);
  }
}
