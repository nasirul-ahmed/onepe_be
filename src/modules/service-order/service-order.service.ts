import { DatabaseService } from '@modules/database';
import { Paginated } from '@modules/database/database.service';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { Injectable } from '@nestjs/common';
import { ErrorCodes, ErrorMessages } from '@shared/constants';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { ProviderStatsService } from '../provider/provider-stats.service';
import { ProviderFactory } from '../provider/provider.factory';

export interface ServiceOrderStatusDto {
  orderId: string;
  status: ServiceOrderStatus;
  serviceType: ServiceType;
  targetIdentifier: string;
  /** Bills only: who was paid, and the service to open for "pay again". */
  billerName?: string;
  customerName?: string;
  serviceSlug?: string;
  amount: number;
  providerReferenceId?: string;
  failureReason?: string;
  createdAt: Date;
  completedAt?: Date;
  // UI uses this to know when to stop polling
  isTerminal: boolean;
}

const TERMINAL_STATUSES = new Set([ServiceOrderStatus.SUCCESS, ServiceOrderStatus.FAILED]);

@Injectable()
export class ServiceOrderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly providerStats: ProviderStatsService,
    private readonly providerFactory: ProviderFactory,
    private readonly orderRepo: ServiceOrderRepository,
  ) {}

  async getStatus(orderId: string, userId: string): Promise<ServiceOrderStatusDto> {
    const order = await this.orderRepo.findById(orderId, userId);
    if (!order)
      throw new NotValidServerError({
        context: this,
        code: ErrorCodes.TRANSACTION_NOT_FOUND,
        message: ErrorMessages[ErrorCodes.TRANSACTION_NOT_FOUND],
      });
    return this.toStatusDto(order);
  }

  async getHistory(userId: string, page = 1, limit = 20): Promise<Paginated<ServiceOrderStatusDto>> {
    const [items, totalItems] = await this.orderRepo.findByUser(userId, page, limit);

    const totalPages = Math.ceil(totalItems / limit);
    const morePages = page < totalPages;

    return {
      items: items.map((o) => this.toStatusDto(o)),
      totalItems: totalItems,
      totalPages,
      morePages,
    };
  }

  // Exposed to admin/dashboard — provider health overview
  async getProviderStats() {
    const providers = this.providerFactory.getAll();
    return this.providerStats.getAllStats(providers.map((p) => p.getId()));
  }

  private toStatusDto(order: ServiceOrder): ServiceOrderStatusDto {
    return {
      orderId: order.id,
      status: order.status,
      serviceType: order.serviceType,
      targetIdentifier: order.targetIdentifier,
      billerName: order.metadata?.billerName,
      customerName: order.metadata?.customerName,
      serviceSlug: order.metadata?.serviceSlug,
      amount: Number(order.amount),
      providerReferenceId: order.providerReferenceId,
      failureReason: order.failureReason,
      createdAt: order.createdAt,
      completedAt: order.completedAt,
      isTerminal: TERMINAL_STATUSES.has(order.status),
    };
  }
}
