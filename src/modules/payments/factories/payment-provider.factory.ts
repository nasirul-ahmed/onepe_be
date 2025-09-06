import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { PaymentsConfigService } from 'src/configuration/payments';
import { IPaymentProvider } from '../interfaces/payment.provider';
import { CashfreeProvider } from '../providers/cashfree.provider';
import { DemoPaymentProvider } from '../providers/demo.provider';
import { RazorpayProvider } from '../providers/razorpay.provider';

@Injectable()
export class PaymentProviderFactory {
  private providers = new Map<PaymentGateway, IPaymentProvider>();

  constructor(
    private readonly razorpayProvider: RazorpayProvider,
    private readonly cashfreeProvider: CashfreeProvider,
    private readonly demoProvider: DemoPaymentProvider,
    private readonly configService: PaymentsConfigService,
  ) {
    this.initializeProviders();
  }

  private initializeProviders(): void {
    const providerMap = new Map<PaymentGateway, IPaymentProvider>([
      [PaymentGateway.RAZORPAY, this.razorpayProvider],
      [PaymentGateway.CASHFREE, this.cashfreeProvider],
      [PaymentGateway.DEMO, this.demoProvider],
      // Add more providers as needed
      // [PaymentGateway.PAYTM, this.paytmProvider], // When implemented
    ]);

    // Register only enabled providers based on configuration
    for (const gatewayName of this.configService.enabledProviders) {
      const provider = providerMap.get(gatewayName);
      if (provider) this.providers.set(gatewayName, provider);
    }

    // Always ensure demo provider is available (for development/testing)
    if (!this.providers.has(PaymentGateway.DEMO)) {
      this.providers.set(PaymentGateway.DEMO, this.demoProvider);
    }
  }

  getProvider(gateway: PaymentGateway): IPaymentProvider {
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

  getAvailableProviders(): PaymentGateway[] {
    return Array.from(this.providers.keys());
  }

  isProviderAvailable(gateway: PaymentGateway): boolean {
    return this.providers.has(gateway);
  }

  registerProvider(gateway: PaymentGateway, provider: IPaymentProvider): void {
    this.providers.set(gateway, provider);
  }

  unregisterProvider(gateway: PaymentGateway): void {
    this.providers.delete(gateway);
  }

  // Method to reinitialize providers (useful for configuration changes)
  reinitializeProviders(): void {
    this.providers.clear();
    this.initializeProviders();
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
