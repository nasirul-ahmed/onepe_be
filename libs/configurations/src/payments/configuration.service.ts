import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { ICashfreeConnectionOptions } from './cashfree/configuration';
import { IRazorpayConnectionOptions } from './razorpay/configuration';

/**
 * Service dealing with payment gateway configuration based operations.
 *
 * @class
 */
@Injectable()
export class PaymentsConfigService {
  constructor(private configService: ConfigService) {}

  get razorpay(): IRazorpayConnectionOptions {
    return this.configService.get<IRazorpayConnectionOptions>('payments.razorpay');
  }

  get cashfree(): ICashfreeConnectionOptions {
    return this.configService.get<ICashfreeConnectionOptions>('payments.cashfree');
  }

  get isRazorpayEnabled(): boolean {
    const config = this.razorpay;
    return !!(config?.keyId && config?.keySecret);
  }

  get isCashfreeEnabled(): boolean {
    const config = this.cashfree;
    return !!(config?.appId && config?.secretKey);
  }

  get enabledProviders(): PaymentGateway[] {
    const providers: PaymentGateway[] = [PaymentGateway.DEMO]; // Demo is always enabled for development
    if (this.isRazorpayEnabled) providers.push(PaymentGateway.RAZORPAY);
    if (this.isCashfreeEnabled) providers.push(PaymentGateway.CASHFREE);
    return providers;
  }

  validateWebhookSecret(provider: 'razorpay' | 'cashfree', secret: string): boolean {
    if (provider === 'razorpay') {
      return this.razorpay?.webhookSecret === secret;
    }
    if (provider === 'cashfree') {
      return this.cashfree?.webhookSecret === secret;
    }
    return false;
  }

  getEnvironment(provider: 'razorpay' | 'cashfree'): string {
    if (provider === 'cashfree') {
      return this.cashfree?.env || 'SANDBOX';
    }
    // Razorpay does not have a separate environment config, it uses the same keys for both
    return 'PRODUCTION'; // Assume production if Razorpay keys are present
  }
}
