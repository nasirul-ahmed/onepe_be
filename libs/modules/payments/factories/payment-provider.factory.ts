import { PaymentsConfigService } from '@configuration/payments';
import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { IPaymentProvider } from '../interfaces/payment-provider.interface';
import { CashfreeProvider } from '../providers/cashfree.provider';
import { RazorpayProvider } from '../providers/razorpay.provider';

@Injectable()
export class PaymentProviderFactory {
  private providers = new Map<PaymentGateway, IPaymentProvider>();

  constructor(
    private readonly razorpay: RazorpayProvider,
    private readonly cashfree: CashfreeProvider,
    private readonly configService: PaymentsConfigService,
  ) {
    const all: IPaymentProvider[] = [this.razorpay, this.cashfree];

    for (const provider of all) {
      if (this.configService.enabledProviders.includes(provider.gateway)) {
        this.providers.set(provider.gateway, provider);
      }
    }
  }

  get(gateway: PaymentGateway): IPaymentProvider {
    const provider = this.providers.get(gateway);
    if (!provider) {
      throw new NotValidServerError({
        context: 'PaymentProviderFactory.getProvider',
        code: ErrorCodes.INVALID_PAYMENT_GATEWAY,
        public: { message: `Payment provider ${gateway} is not available or not configured` },
      });
    }
    return provider;
  }

  availableGateways(): PaymentGateway[] {
    return [...this.providers.keys()];
  }

  // Get provider statistics for monitoring
  getProviderStats(): Record<string, any> {
    const stats: Record<string, any> = {};

    for (const [gateway, provider] of this.providers.entries()) {
      stats[gateway] = {
        available: true,
        type: provider.constructor.name,
      };

      // Add demo-specific stats if it's the demo provider
      if (gateway === PaymentGateway.DEMO && 'getPaymentStats' in provider) {
        stats[gateway].demoStats = (provider as any).getPaymentStats();
      }
    }

    return stats;
  }
}
