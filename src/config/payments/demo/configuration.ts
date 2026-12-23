import { registerAs } from '@nestjs/config';

export interface IDemoPaymentOptions {
  /** PAYMENTS_DEMO_ENABLED=true. Refused at boot when NODE_ENV=production. */
  enabled: boolean;
  /** Signs and verifies demo webhooks. Required when enabled; there is deliberately no fallback. */
  webhookSecret: string;
}

export default registerAs('payments.demo', (): IDemoPaymentOptions => ({
  enabled: (process.env.PAYMENTS_DEMO_ENABLED || '').toLowerCase() === 'true',
  webhookSecret: process.env.DEMO_WEBHOOK_SECRET || '',
}));
