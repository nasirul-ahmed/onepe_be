import { ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { ServiceOrderService } from '@modules/service-order/service-order.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SERVICE_ORDER_PROCESS_EVENT } from '@shared/constants/events';
import { MobileRechargeMetadata } from '@shared/interfaces/ServicesMetadata';
import { randomUUID } from 'crypto';
import { PlansService } from '../../mobile-plans/plans.service';
import { WalletService } from '../../wallet/wallet.service';
import { InitiateRechargeDto } from './dto/initiate-recharge.dto';

@Injectable()
export class MobileRechargeService {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly walletService: WalletService,
    private readonly orderService: ServiceOrderService,
    private readonly plansService: PlansService,
    private readonly eventEmitter: EventEmitter2,
    private readonly orderRepo: ServiceOrderRepository,
  ) {}

  async initiate(dto: InitiateRechargeDto, userId: string): Promise<{ orderId: string }> {
    // Validate plan if provided, ensure amount matches
    // if (dto.planId) {
    //   const plan = await this.plansService.findOne(dto.planId);
    //   if (!plan) {
    //     throw new NotValidServerError({
    //       context: this,
    //       code: ErrorCodes.PLAN_NOT_FOUND,
    //       message: ErrorMessages[ErrorCodes.PLAN_NOT_FOUND],
    //     });
    //   }

    //   if (Number(plan.amount) !== Number(dto.amount) || Number(dto.amount) < 0) {
    //     throw new NotValidClientError({
    //       context: this,
    //       code: ErrorCodes.INVALID_AMOUNT,
    //       message: ErrorMessages[ErrorCodes.INVALID_AMOUNT],
    //     });
    //   }
    // }

    // Reserve wallet balance — throws if insufficient
    const orderId = `SO_${randomUUID()}`;
    const metadata: MobileRechargeMetadata = {
      phoneNumber: dto.mobileNumber,
      operatorId: dto.operatorId,
      circleId: dto.circleId,
      planId: dto.planId,
    };

    const reservedBalace = await this.walletService.reserveBalance({
      userId,
      amount: dto.amount,
      transactionId: orderId,
      idempotencyKey: orderId,
      description: `Mobile recharge for ${dto.mobileNumber}`,
      metadata: { serviceType: ServiceType.MOBILE_RECHARGE, ...metadata },
    });

    this.monitor.info(`[Balance Reserved] for order: ${orderId} with amount ${dto.amount}`, { data: reservedBalace });

    await this.orderRepo.create({
      id: orderId,
      userId: userId,
      transactionId: orderId, // same as wallet reference
      serviceType: ServiceType.MOBILE_RECHARGE,
      status: ServiceOrderStatus.INITIATED,
      targetIdentifier: dto.mobileNumber,
      amount: dto.amount, // TODO: this should plan amount as user will send the planID
      metadata,
    });

    // Fire and forget — HTTP response returns immediately
    this.eventEmitter.emit(SERVICE_ORDER_PROCESS_EVENT, { orderId });

    return { orderId };
  }

  getStatus(orderId: string, userId: string) {
    return this.orderService.getStatus(orderId, userId);
  }
}
