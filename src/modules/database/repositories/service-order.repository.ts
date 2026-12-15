import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { ServiceOrder, ServiceOrderStatus } from '../entities/service-order.entity';

const MAX_RETRIES = 3;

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

  findStaleOrders(before: Date): Promise<ServiceOrder[]> {
    return this.repo.find({
      where: {
        status: ServiceOrderStatus.PENDING,
        createdAt: LessThan(before),
      },
    });
  }
}
