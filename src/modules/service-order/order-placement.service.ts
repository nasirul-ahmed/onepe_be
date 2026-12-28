import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { WalletService } from '@modules/wallet/wallet.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SERVICE_ORDER_PROCESS_EVENT } from '@shared/constants/events';
import { paiseToRupees } from '@shared/helpers/money';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';

export interface OrderRequest {
  userId: string;
  clientRequestId: string;
  serviceType: ServiceType;
  targetIdentifier: string;
  amountPaise: number;
  /** Shown in the user's history. */
  description: string;
  metadata: Record<string, unknown>;
  /** Kept on the order only: the wallet ledger is never changed or cleaned up, so personal details stay out of it. */
  personalData?: Record<string, unknown>;
  billQuoteId?: string;
  /**
   * Last check inside the transaction, after the user's wallet row is locked. Two requests of one user can't both be
   * here at once, so what it reads can't change before the commit. Throw to refuse: the hold is rolled back.
   */
  verify?: (manager: EntityManager) => Promise<void>;
}

/**
 * The one way to start a paid service order (recharges and bills): holds the money and creates the order together, then
 * hands the order to the processor. The provider is only called after the commit.
 */
@Injectable()
export class OrderPlacementService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly orderRepo: ServiceOrderRepository,
    private readonly eventEmitter: EventEmitter2,
    private readonly monitor: MonitoringService,
  ) {}

  /** The order an earlier send of this request created, if any. Ask before anything that could refuse a repeat. */
  findEarlier(userId: string, clientRequestId: string): Promise<ServiceOrder | null> {
    return this.orderRepo.findByClientRequest(userId, clientRequestId);
  }

  /** `repeated` is set when the same request, sent twice at once, had already created the order. */
  async place(request: OrderRequest): Promise<{ order: ServiceOrder; repeated: boolean }> {
    const { userId, clientRequestId, serviceType, amountPaise } = request;
    const orderId = `SO_${randomUUID()}`;

    // The hold and the order commit together or not at all: a hold without an order would keep the money
    // held with nothing to ever finalize it.
    let order: ServiceOrder;
    try {
      order = await this.dataSource.transaction(async (manager) => {
        await this.walletService.reserveBalance(
          {
            userId,
            amount: amountPaise,
            transactionId: orderId,
            idempotencyKey: orderId,
            description: request.description,
            metadata: { serviceType, ...request.metadata },
          },
          manager,
        );
        await request.verify?.(manager);
        return this.orderRepo.create(
          {
            id: orderId,
            userId,
            clientRequestId,
            billQuoteId: request.billQuoteId ?? null,
            transactionId: orderId, // same as wallet reference
            serviceType,
            status: ServiceOrderStatus.INITIATED,
            targetIdentifier: request.targetIdentifier,
            amount: paiseToRupees(amountPaise), // decimal(10,2) rupees
            metadata: { ...request.metadata, ...request.personalData },
          },
          manager,
        );
      });
    } catch (error) {
      // The same request sent twice at once: the other one won. This one was rolled back, hold included, either by
      // the unique index on (userId, clientRequestId) or because the other had already held the balance.
      const winner = await this.findEarlier(userId, clientRequestId);
      if (winner) return { order: winner, repeated: true };
      throw error;
    }

    this.monitor.info(`[Balance Reserved] for order: ${orderId} with amount ${amountPaise} paise`);

    // Fire and forget — HTTP response returns immediately. Emitted only after the commit above.
    this.eventEmitter.emit(SERVICE_ORDER_PROCESS_EVENT, { orderId });
    return { order, repeated: false };
  }
}
