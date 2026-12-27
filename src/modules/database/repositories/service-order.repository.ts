import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ServiceOrder, ServiceOrderStatus } from '../entities/service-order.entity';

/** Retry budget for provider polling. An order that uses it up is parked: `needsReviewAt` takes it out of every sweep. */
export const MAX_RETRIES = 3;

@Injectable()
export class ServiceOrderRepository {
  constructor(@InjectRepository(ServiceOrder) private readonly repo: Repository<ServiceOrder>) {}

  /** Pass `manager` to insert inside the caller's transaction (recharge initiation inserts it with the hold). */
  create(data: Partial<ServiceOrder>, manager?: EntityManager): Promise<ServiceOrder> {
    const repo = manager ? manager.getRepository(ServiceOrder) : this.repo;
    return repo.save(repo.create(data));
  }

  /**
   * Moves an order to a new status only if it is still in one of `from`, in one statement. Returns false when
   * another worker got there first, so two processors or crons can never both act on the same order.
   */
  async transition(
    id: string,
    from: readonly ServiceOrderStatus[],
    data: Partial<ServiceOrder> & { status: ServiceOrderStatus },
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await (manager ? manager.getRepository(ServiceOrder) : this.repo)
      .createQueryBuilder()
      .update(ServiceOrder)
      .set(data)
      .where('id = :id AND status IN (:...from)', { id, from })
      .execute();
    return result.affected === 1;
  }

  findById(id: string, userId?: string): Promise<ServiceOrder | null> {
    return this.repo.findOne({
      where: { id, ...(userId && { userId }) },
    });
  }

  /** The order an earlier send of the same request created (M11.2). Read it under the wallet lock to be sure. */
  findByClientRequest(userId: string, clientRequestId: string, manager?: EntityManager): Promise<ServiceOrder | null> {
    const repo = manager ? manager.getRepository(ServiceOrder) : this.repo;
    return repo.findOne({ where: { userId, clientRequestId } });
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
      .andWhere('o.needsReviewAt IS NULL')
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

  /** Like update, but leaves the row alone once it is SUCCESS or FAILED. */
  async updateIfOpen(id: string, data: Partial<ServiceOrder>): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update(ServiceOrder)
      .set(data)
      .where('id = :id AND status IN (:...open)', {
        id,
        open: [ServiceOrderStatus.INITIATED, ServiceOrderStatus.PROCESSING, ServiceOrderStatus.PENDING],
      })
      .execute();
  }

  async update(id: string, data: Partial<ServiceOrder>): Promise<void> {
    return this.repo.update({ id }, data).then(() => undefined);
  }

  /**
   * Bounded, and skips orders already parked for review — without that filter every sweep
   * would re-pick the same unresolved orders forever.
   *
   * Includes PROCESSING: an order is PROCESSING only while the provider call is in flight (provider timeouts
   * are seconds; the cutoff is 90s). Still PROCESSING after that means the process died mid-call, the outcome
   * is unknown, and the funds are held. Without this the order would sit there forever with nobody alerted.
   */
  /**
   * INITIATED orders older than `before`: saved with their hold, but never claimed by the processor (it crashed, or
   * the in-process event was lost). Parked ones (needsReviewAt set) are skipped like in findStaleOrders.
   */
  findUnclaimedOrders(olderThanMs: number, limit = 50): Promise<ServiceOrder[]> {
    return (
      this.repo
        .createQueryBuilder('o')
        .where('o.status = :status', { status: ServiceOrderStatus.INITIATED })
        // Database clock on both sides (createdAt is set by Postgres): an app server whose clock runs ahead must not
        // fail an order that was created a moment ago.
        .andWhere(`o.createdAt < now() - make_interval(secs => :secs)`, { secs: olderThanMs / 1000 })
        .andWhere('o.needsReviewAt IS NULL')
        .orderBy('o.createdAt', 'ASC')
        .limit(limit)
        .getMany()
    );
  }

  findStaleOrders(before: Date, limit = 50): Promise<ServiceOrder[]> {
    return this.repo
      .createQueryBuilder('o')
      .where('o.status IN (:...statuses)', { statuses: [ServiceOrderStatus.PENDING, ServiceOrderStatus.PROCESSING] })
      .andWhere('o.createdAt < :before', { before })
      .andWhere('o.needsReviewAt IS NULL')
      .orderBy('o.createdAt', 'ASC')
      .limit(limit)
      .getMany();
  }
}
