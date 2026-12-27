import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { ServiceOrderRepository } from '@modules/database/repositories/service-order.repository';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { ServiceOrderService } from '@modules/service-order/service-order.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import {
  PLAN_PRICE_MISMATCH_EVENT,
  PlanPriceMismatchEvent,
  SERVICE_ORDER_PROCESS_EVENT,
} from '@shared/constants/events';
import { ClientError } from '@shared/errors/client/client.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { formatPaise, paiseToRupees, rupeesToPaise } from '@shared/helpers/money';
import { MobileRechargeMetadata } from '@shared/interfaces/ServicesMetadata';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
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
    private readonly dataSource: DataSource,
    private readonly providers: ProviderFactory,
  ) {}

  /** `madeAt` is set when an earlier send of the request had already created the order. */
  async initiate(dto: InitiateRechargeDto, userId: string): Promise<{ orderId: string; madeAt?: Date }> {
    // A retry of a request that already created its order: answer with that order, whatever has changed since.
    const earlier = await this.orderRepo.findByClientRequest(userId, dto.clientRequestId);
    if (earlier) return this.replay(earlier, dto);

    // Every provider switched off in the CMS: refuse before holding any money (Phase C).
    if (!this.providers.canTakeNewOrders()) {
      throw new ClientError({
        context: MobileRechargeService.name,
        code: ErrorCodes.RECHARGES_UNAVAILABLE,
        httpCode: HttpStatus.SERVICE_UNAVAILABLE,
        public: { message: ErrorMessages[ErrorCodes.RECHARGES_UNAVAILABLE] },
      });
    }

    // The charged amount comes from the plan row, never from the request. The plan must also belong to
    // the operator/circle the caller claims, otherwise a ₹19 plan id could be paired with any operator.
    const plan = await this.plansService.getPlanForSale(dto.planId);

    if (plan.operatorId !== dto.operatorId || (dto.circleId && plan.circleId !== dto.circleId)) {
      throw new NotValidClientError({
        context: MobileRechargeService.name,
        code: ErrorCodes.PLAN_NOT_FOUND,
        message: ErrorMessages[ErrorCodes.PLAN_NOT_FOUND],
      });
    }

    // `mobile_plans.amount` is decimal(10,2) rupees; the wallet works in integer paise. One explicit
    // conversion here is the only place the two units meet.
    const amountInRupees = Number(plan.amount);
    const amountInPaise = rupeesToPaise(plan.amount);

    if (!(amountInPaise > 0)) {
      throw new NotValidClientError({
        context: MobileRechargeService.name,
        code: ErrorCodes.INVALID_AMOUNT,
        message: ErrorMessages[ErrorCodes.INVALID_AMOUNT],
      });
    }

    if (rupeesToPaise(dto.expectedAmount) !== amountInPaise) {
      await this.refuseChangedPrice(dto, plan, amountInPaise, userId);
    }

    const orderId = `SO_${randomUUID()}`;
    const metadata: MobileRechargeMetadata = {
      phoneNumber: dto.mobileNumber,
      operatorId: dto.operatorId,
      circleId: dto.circleId ?? plan.circleId,
      planId: dto.planId,
    };

    // The hold and the order commit together or not at all: a hold without an order would keep the money
    // held with nothing to ever finalize it.
    try {
      await this.dataSource.transaction(async (manager) => {
        await this.walletService.reserveBalance(
          {
            userId,
            amount: amountInPaise,
            transactionId: orderId,
            idempotencyKey: orderId,
            description: `Mobile recharge for ${dto.mobileNumber}`,
            metadata: { serviceType: ServiceType.MOBILE_RECHARGE, ...metadata },
          },
          manager,
        );

        await this.orderRepo.create(
          {
            id: orderId,
            userId: userId,
            clientRequestId: dto.clientRequestId,
            transactionId: orderId, // same as wallet reference
            serviceType: ServiceType.MOBILE_RECHARGE,
            status: ServiceOrderStatus.INITIATED,
            targetIdentifier: dto.mobileNumber,
            amount: amountInRupees, // decimal(10,2) rupees — see the conversion above
            metadata,
          },
          manager,
        );
      });
    } catch (error) {
      // The same request sent twice at once: the other one won. This one was rolled back, hold included, either by
      // the unique index on (userId, clientRequestId) or because the other had already held the balance.
      const winner = await this.orderRepo.findByClientRequest(userId, dto.clientRequestId);
      if (winner) return this.replay(winner, dto);
      throw error;
    }

    this.monitor.info(`[Balance Reserved] for order: ${orderId} with amount ${amountInPaise} paise`);

    // Fire and forget — HTTP response returns immediately. Emitted only after the commit above.
    this.eventEmitter.emit(SERVICE_ORDER_PROCESS_EVENT, { orderId });

    return { orderId };
  }

  /** The order an earlier send of this request created. The id must not be reused for a different recharge. */
  private replay(order: ServiceOrder, dto: InitiateRechargeDto): { orderId: string; madeAt: Date } {
    const { planId, operatorId } = order.metadata as MobileRechargeMetadata;
    if (order.targetIdentifier !== dto.mobileNumber || planId !== dto.planId || operatorId !== dto.operatorId) {
      throw new ClientError({
        context: MobileRechargeService.name,
        code: ErrorCodes.REQUEST_ID_REUSED,
        httpCode: HttpStatus.CONFLICT,
        message: 'This request was already used for a different recharge.',
      });
    }
    this.monitor.info(`Repeated recharge request answered with order ${order.id}`);
    return { orderId: order.id, madeAt: order.createdAt };
  }

  /** Nothing is held or created. The user is told the new price, and staff get an alert in the CMS. */
  private async refuseChangedPrice(
    dto: InitiateRechargeDto,
    plan: MobilePlan,
    currentPaise: number,
    userId: string,
  ): Promise<never> {
    // The list the user picked from may be a cached copy with the old price; without this they'd see it again.
    await this.plansService.forgetCached(plan.operatorId, plan.circleId);

    const event: PlanPriceMismatchEvent = {
      planId: plan.id,
      operatorId: plan.operatorId,
      circleId: plan.circleId,
      planName: plan.planName ?? plan.description,
      shownPaise: rupeesToPaise(dto.expectedAmount),
      currentPaise,
      userId,
    };
    this.eventEmitter.emit(PLAN_PRICE_MISMATCH_EVENT, event);

    throw new ClientError({
      context: MobileRechargeService.name,
      code: ErrorCodes.PLAN_PRICE_CHANGED,
      httpCode: HttpStatus.CONFLICT,
      public: {
        message: `The price of this plan is now ${formatPaise(currentPaise)}. You have not been charged.`,
        currentAmount: paiseToRupees(currentPaise),
      },
    });
  }

  getStatus(orderId: string, userId: string) {
    return this.orderService.getStatus(orderId, userId);
  }
}
