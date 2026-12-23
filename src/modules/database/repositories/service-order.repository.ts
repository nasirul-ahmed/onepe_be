import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServiceOrder, ServiceOrderStatus } from '../entities/service-order.entity';

/**
 * Retry budget for provider polling. Also the marker the scheduler uses to park an order it could not
 * resolve: `retryCount >= MAX_RETRIES` takes an order out of both the poll and the expiry sweep.
 */
export const MAX_RETRIES = 3;

@Injectable()
export class ServiceOrderRepository {
  constructor(@InjectRepository(ServiceOrder) private readonly repo: Repository<ServiceOrder>) {}

  create(data: Partial<ServiceOrder>): Promise<ServiceOrder> {
    return this.repo.save(this.repo.create(data));
  }

  findById(id: string, userId?: string): Promise<ServiceOrder | null> {
    return this.repo.findOne({
      where: { id, ...(userId && { userId }) },
    });
  }

  findByTransactionId(transactionId: string): Promise<ServiceOrder | null> {
    return this.repo.findOne({ where: { transactionId } });
  }

  findByProviderRef(providerReferenceId: string): Promise<ServiceOrder | null> {
    return this.repo.findOne({ where: { providerReferenceId } });
  }

  // Scheduler uses this — only orders whose nextRetryAt has passed
  findPendingDue(limit = 50): Promise<ServiceOrder[]> {
    return this.repo
      .createQueryBuilder('o')
      .where('o.status = :status', { status: ServiceOrderStatus.PENDING })
      .andWhere('o.nextRetryAt <= :now', { now: new Date() })
      .andWhere('o.retryCount < :max', { max: MAX_RETRIES })
      .orderBy('o.nextRetryAt', 'ASC')
      .limit(limit)
      .getMany();
  }

  findByUser(userId: string, page = 1, limit = 20): Promise<[ServiceOrder[], number]> {
    return this.repo.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async update(id: string, data: Partial<ServiceOrder>): Promise<void> {
    return this.repo.update({ id }, data).then(() => undefined);
  }

  /**
   * Bounded, and skips orders already parked at the retry ceiling — without that filter every sweep
   * would re-pick the same unresolved orders forever.
   *
   * Includes PROCESSING: an order is PROCESSING only while the provider call is in flight (provider timeouts
   * are seconds; the cutoff is 90s). Still PROCESSING after that means the process died mid-call, the outcome
   * is unknown, and the funds are held. Without this the order would sit there forever with nobody alerted.
   */
  findStaleOrders(before: Date, limit = 50): Promise<ServiceOrder[]> {
    return this.repo
      .createQueryBuilder('o')
      .where('o.status IN (:...statuses)', { statuses: [ServiceOrderStatus.PENDING, ServiceOrderStatus.PROCESSING] })
      .andWhere('o.createdAt < :before', { before })
      .andWhere('o.retryCount < :max', { max: MAX_RETRIES })
      .orderBy('o.createdAt', 'ASC')
      .limit(limit)
      .getMany();
  }
}
