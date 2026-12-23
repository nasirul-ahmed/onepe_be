import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import cashfreeConfig from './cashfree/configuration';
import { PaymentsConfigService } from './configuration.service';
import demoConfig from './demo/configuration';
import generalConfig from './general/configuration';
import razorpayConfig from './razorpay/configuration';

/**
 * Import and provide payment gateway configuration related classes.
 *
 * @module
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      load: [razorpayConfig, cashfreeConfig, demoConfig, generalConfig],
      envFilePath: ['.env'],
      isGlobal: true,
    }),
  ],
  providers: [ConfigService, PaymentsConfigService],
  exports: [ConfigService, PaymentsConfigService],
})
export class PaymentsConfigModule {}
