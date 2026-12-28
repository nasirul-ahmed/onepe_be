import { AppConfigModule } from '@configuration/app';
import { IntegrationsConfigModule } from '@configuration/integrations';
import { AppServiceModule } from '@modules/app-services/app-services.module';
import { PlansModule } from '@modules/mobile-plans/plans.module';
import { ProviderModule } from '@modules/provider/provider.module';
import { ServiceOrderModule } from '@modules/service-order/service-order.module';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { MobileRechargeService } from './mobile-recharge.service';
import { OperatorDetectionService } from './operator-detection.service';

@Module({
  imports: [
    AppConfigModule,
    IntegrationsConfigModule,
    ServiceOrderModule,
    AppServiceModule,
    PlansModule,
    MonitoringModule,
    ProviderModule,
  ],
  providers: [MobileRechargeService, OperatorDetectionService],
  exports: [MobileRechargeService, OperatorDetectionService],
})
export class MobileRechargeModule {}
