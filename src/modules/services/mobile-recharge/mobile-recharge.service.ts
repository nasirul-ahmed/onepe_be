import { AppServices } from '@modules/app-services/app-services.service';
import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { ServiceOrder, ServiceType } from '@modules/database/entities/service-order.entity';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { OrderPlacementService } from '@modules/service-order/order-placement.service';
import { ServiceOrderService } from '@modules/service-order/service-order.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { PLAN_PRICE_MISMATCH_EVENT, PlanPriceMismatchEvent } from '@shared/constants/events';
import { ClientError } from '@shared/errors/client/client.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { formatPaise, paiseToRupees, rupeesToPaise } from '@shared/helpers/money';
import { MobileRechargeMetadata } from '@shared/interfaces/ServicesMetadata';
import { PlansService } from '../../mobile-plans/plans.service';
import { InitiateRechargeDto } from './dto/initiate-recharge.dto';

@Injectable()
export class MobileRechargeService {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly orderService: ServiceOrderService,
    private readonly plansService: PlansService,
    private readonly eventEmitter: EventEmitter2,
    private readonly placement: OrderPlacementService,
    private readonly appServices: AppServices,
    private readonly providers: ProviderFactory,
  ) {}

  /** `madeAt` is set when an earlier send of the request had already created the order. */
  async initiate(dto: InitiateRechargeDto, userId: string): Promise<{ orderId: string; madeAt?: Date }> {
    // A retry of a request that already created its order: answer with that order, whatever has changed since.
    const earlier = await this.placement.findEarlier(userId, dto.clientRequestId);
    if (earlier) return this.replay(earlier, dto);

    // Hidden in the CMS, or every provider switched off: refuse before holding any money.
    if ((await this.appServices.isScreenOff('mobile_recharge')) || !this.providers.canTakeNewOrders()) {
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

    const metadata: MobileRechargeMetadata = {
      phoneNumber: dto.mobileNumber,
      operatorId: dto.operatorId,
      circleId: dto.circleId ?? plan.circleId,
      planId: dto.planId,
    };
    const { order, repeated } = await this.placement.place({
      userId,
      clientRequestId: dto.clientRequestId,
      serviceType: ServiceType.MOBILE_RECHARGE,
      targetIdentifier: dto.mobileNumber,
      amountPaise: amountInPaise,
      description: `Mobile recharge for ${dto.mobileNumber}`,
      metadata: { ...metadata },
    });
    return repeated ? this.replay(order, dto) : { orderId: order.id };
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
