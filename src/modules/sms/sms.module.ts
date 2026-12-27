import { IntegrationsConfigModule } from '@configuration/integrations';
import { MonitoringModule } from '@monitoring';
import { Module } from '@nestjs/common';
import { SmsSender } from './sms-sender';
import { TwilioSmsSender } from './twilio-sms-sender';

/** Text messages. To change vendor, write another SmsSender and name it here. */
@Module({
  imports: [IntegrationsConfigModule, MonitoringModule],
  providers: [{ provide: SmsSender, useClass: TwilioSmsSender }],
  exports: [SmsSender],
})
export class SmsModule {}
