import { registerAs } from '@nestjs/config';

export interface ICashfreeConnectionOptions {
  env?: string;
  appId: string;
  secretKey: string;
  webhookSecret: string;
  baseUrl: string;
}

export default registerAs(
  'payments.cashfree',
  (): ICashfreeConnectionOptions => ({
    env: process.env.CASHFREE_ENV || 'SANDBOX',
    appId: process.env.CASHFREE_APP_ID || '',
    secretKey: process.env.CASHFREE_SECRET_KEY || '',
    webhookSecret: process.env.CASHFREE_WEBHOOK_SECRET || '',
    baseUrl: process.env.CASHFREE_BASE_URL || 'https://api.cashfree.com',
  }),
);
