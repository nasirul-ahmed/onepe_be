import { registerAs } from '@nestjs/config';

export interface IRazorpayConnectionOptions {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export default registerAs(
  'payments.razorpay',
  (): IRazorpayConnectionOptions => ({
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  }),
);
