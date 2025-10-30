export interface IRazorpayConnectionOptions {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface ICashfreeConnectionOptions {
  appId: string;
  secretKey: string;
  webhookSecret: string;
  baseUrl: string;
}

export interface IPaymentProvider {
  name: string;
  enabled: boolean;
  config: IRazorpayConnectionOptions | ICashfreeConnectionOptions;
}

export interface IPaymentResponse {
  success: boolean;
  transactionId?: string;
  paymentId?: string;
  orderId?: string;
  amount?: number;
  currency?: string;
  status?: string;
  error?: string;
}

export interface IWebhookData {
  provider: 'razorpay' | 'cashfree';
  event: string;
  data: any;
  signature?: string;
}
