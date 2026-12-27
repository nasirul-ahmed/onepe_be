import { registerAs } from '@nestjs/config';
import * as env from 'env-var';

export interface IntegrationsConfigOptions {
  plansApi: { url: string; key: string };
  operatorLookup: { url: string; key: string };
  twilio: { accountSid: string; authToken: string; from: string; messagingServiceSid: string };
}

const text = (name: string) => env.get(name).default('').asString().trim();

/** Outside services other than payments. All optional: an empty value means "not connected yet". */
export const getIntegrationsConfigFromEnv = (): IntegrationsConfigOptions => ({
  plansApi: { url: text('PLANS_API_URL'), key: text('PLANS_API_KEY') },
  operatorLookup: { url: text('MNP_LOOKUP_API_URL'), key: text('MNP_LOOKUP_API_KEY') },
  twilio: {
    accountSid: text('TWILIO_ACCOUNT_SID'),
    authToken: text('TWILIO_AUTH_TOKEN'),
    // One of the two: a sender number/id, or a messaging service (needed for a registered Indian sender).
    from: text('TWILIO_FROM'),
    messagingServiceSid: text('TWILIO_MESSAGING_SERVICE_SID'),
  },
});

export default registerAs('integrations', getIntegrationsConfigFromEnv);
