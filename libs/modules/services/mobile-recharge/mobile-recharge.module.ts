import { PlansModule } from '@modules/mobile-plans/plans.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { WalletModule } from '@modules/wallet/wallet.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { MobileRechargeService } from './mobile-recharge.service';
import { OperatorDetectionService } from './operator-detection.service';

@Module({
  imports: [EventEmitterModule.forRoot(), ServiceOrderModule, WalletModule, PlansModule, MonitoringModule],
  providers: [MobileRechargeService, OperatorDetectionService],
  exports: [MobileRechargeService, OperatorDetectionService],
})
export class MobileRechargeModule {}
