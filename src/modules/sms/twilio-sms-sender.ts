import { IntegrationsConfigService } from '@configuration/integrations';
import { BasicAuthorization, HttpRequest, HttpRequestOptions, MethodsEnum } from '@http-request';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { SmsSender } from './sms-sender';

/** Twilio's "create message" call: https://www.twilio.com/docs/messaging/api/message-resource */
@Injectable()
export class TwilioSmsSender extends SmsSender {
  constructor(
    private readonly integrations: IntegrationsConfigService,
    private readonly monitor: MonitoringService,
  ) {
    super();
  }

  isConfigured(): boolean {
    const { accountSid, authToken, from, messagingServiceSid } = this.integrations.twilio;
    return Boolean(accountSid && authToken && (from || messagingServiceSid));
  }

  async send(to: string, text: string): Promise<void> {
    const { accountSid, authToken, from, messagingServiceSid } = this.integrations.twilio;
    const form = new URLSearchParams({ To: to, Body: text });
    if (messagingServiceSid) form.set('MessagingServiceSid', messagingServiceSid);
    else form.set('From', from);

    const request = new HttpRequestOptions<string>({
      method: MethodsEnum.POST,
      url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      body: form.toString(),
    });
    request.setAuth(new BasicAuthorization(accountSid, authToken));
    request.addHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' });

    const response = await HttpRequest.execute<string, { sid?: string; code?: number }>(request);
    if (!response.success) {
      // Never the error object, the number or the text: they carry the auth token, the phone number and the code.
      this.monitor.error('SMS not sent', {
        context: TwilioSmsSender.name,
        data: { status: response.status, twilioCode: response.body?.code },
      });
      throw new Error('The SMS provider did not accept the message');
    }
    this.monitor.info('SMS accepted by the provider', {
      context: TwilioSmsSender.name,
      data: { sid: response.body?.sid },
    });
  }
}
