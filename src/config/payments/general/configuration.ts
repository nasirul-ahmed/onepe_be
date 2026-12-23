import { registerAs } from '@nestjs/config';

export interface IPaymentsGeneralOptions {
  /** PAYMENTS_DEFAULT_GATEWAY: razorpay | cashfree | demo. Defaults to cashfree (the previous hard-coded value). */
  defaultGateway: string;
}

export default registerAs('payments.general', (): IPaymentsGeneralOptions => ({
  defaultGateway: (process.env.PAYMENTS_DEFAULT_GATEWAY || 'cashfree').trim().toLowerCase(),
}));
