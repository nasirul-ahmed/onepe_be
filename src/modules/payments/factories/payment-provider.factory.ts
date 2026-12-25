import { AppConfigService } from '@configuration/app';
import { PaymentsConfigService } from '@configuration/payments';
import { MonitoringService } from '@modules/monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { DEV_ONLY_ENVS, isDevOnlyEnv } from '@shared/helpers/environment';
import { IPaymentProvider } from '../interfaces/payment-provider.interface';
import { PaymentGatewaySettingsService } from '../payment-gateway-settings.service';
import { CashfreeProvider } from '../providers/cashfree.provider';
import { DemoPaymentProvider } from '../providers/demo.provider';
import { RazorpayProvider } from '../providers/razorpay.provider';

@Injectable()
export class PaymentProviderFactory {
  private providers = new Map<PaymentGateway, IPaymentProvider>();
  private readonly configuredDefault: PaymentGateway;

  constructor(
    private readonly razorpay: RazorpayProvider,
    private readonly cashfree: CashfreeProvider,
    private readonly demo: DemoPaymentProvider,
    private readonly configService: PaymentsConfigService,
    private readonly appConfig: AppConfigService,
    private readonly monitoring: MonitoringService,
    private readonly settings: PaymentGatewaySettingsService,
  ) {
    const all: IPaymentProvider[] = [this.razorpay, this.cashfree];

    for (const provider of all) {
      if (this.configService.enabledProviders.includes(provider.gateway)) {
        this.providers.set(provider.gateway, provider);
      }
    }

    if (this.configService.isDemoRequested) {
      this.assertDemoAllowed();
      this.providers.set(this.demo.gateway, this.demo);
      this.monitoring.warn('Demo payment gateway ENABLED — simulated payments credit real wallet rows', {
        context: 'PaymentProviderFactory',
        data: { env: this.appConfig.env },
      });
    }

    this.configuredDefault = this.resolveDefaultGateway();
    // Phase C: env only seeds the settings table on first boot; after that the CMS decides.
    this.settings.useSeed({ installed: this.availableGateways(), envDefault: this.configuredDefault });
  }

  /**
   * Any gateway whose adapter is loaded, switched on or not. Webhooks, status checks and refunds use this: a gateway
   * switched off in the CMS must still settle the top-ups it already took.
   */
  get(gateway: PaymentGateway): IPaymentProvider {
    const provider = this.providers.get(gateway);
    if (!provider) {
      throw new NotValidServerError({
        context: 'PaymentProviderFactory.getProvider',
        code: ErrorCodes.INVALID_PAYMENT_GATEWAY,
        public: { message: `Payment provider ${gateway} is not available or yet to be configured` },
      });
    }
    return provider;
  }

  /**
   * The adapter for a NEW top-up: loaded (credentials in env, demo allowed here) and switched on in the CMS.
   * Otherwise top-ups are paused with a 503 the app can show, before anything is written.
   */
  forNewTopup(gateway: PaymentGateway): IPaymentProvider {
    const provider = this.providers.get(gateway);
    if (!provider || !this.settings.get(gateway)?.isActive) {
      throw new ClientError({
        context: 'PaymentProviderFactory.forNewTopup',
        code: ErrorCodes.TOPUPS_UNAVAILABLE,
        httpCode: HttpStatus.SERVICE_UNAVAILABLE,
        public: { message: ErrorMessages[ErrorCodes.TOPUPS_UNAVAILABLE] },
        internal: { gateway, loaded: !!provider },
      });
    }
    return provider;
  }

  /** Why a gateway can't take payments regardless of the CMS switch, for the CMS screen. Undefined when it can. */
  unavailableReason(gateway: PaymentGateway): string | undefined {
    if (this.providers.has(gateway)) return undefined;
    if (gateway === PaymentGateway.DEMO) {
      return 'The demo gateway needs PAYMENTS_DEMO_ENABLED=true and NODE_ENV=development or test';
    }
    return `No ${gateway} credentials in env`;
  }

  isAvailable(gateway: PaymentGateway): boolean {
    return this.providers.has(gateway);
  }

  /** The gateway new top-ups use: the CMS default, or PAYMENTS_DEFAULT_GATEWAY until the settings have loaded. */
  defaultGateway(): PaymentGateway {
    return this.settings.defaultName() ?? this.configuredDefault;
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
    }

    return stats;
  }

  /**
   * Boot-time refusal, not a request-time check: a simulated gateway that can mark payments successful must
   * never be reachable in production, and a missing secret would leave its webhooks unverifiable.
   */
  private assertDemoAllowed(): void {
    // An allowlist, not "!== production": a deployment spelling it prod, staging or live must not load the demo.
    const env = this.appConfig.env;
    if (!isDevOnlyEnv(env)) {
      throw new Error(
        `PAYMENTS_DEMO_ENABLED=true is not allowed when NODE_ENV=${env || '(unset)'} — only ${DEV_ONLY_ENVS.join(' or ')}. ` +
          '(NODE_ENV defaults to production when unset.) Unset PAYMENTS_DEMO_ENABLED, or set NODE_ENV=development for local use.',
      );
    }
    if (!this.configService.demo?.webhookSecret) {
      throw new Error('PAYMENTS_DEMO_ENABLED=true requires DEMO_WEBHOOK_SECRET to be set.');
    }
  }

  private resolveDefaultGateway(): PaymentGateway {
    const gateway = this.configService.defaultGateway;
    if (!gateway) {
      throw new Error(
        `PAYMENTS_DEFAULT_GATEWAY="${this.configService.rawDefaultGateway}" is not one of: ${Object.values(PaymentGateway).join(', ')}.`,
      );
    }
    if (gateway === PaymentGateway.DEMO && !this.providers.has(gateway)) {
      throw new Error('PAYMENTS_DEFAULT_GATEWAY=demo requires PAYMENTS_DEMO_ENABLED=true.');
    }
    if (!this.providers.has(gateway)) {
      // Not fatal: the app has always booted without gateway credentials. Top-ups fail per request instead.
      this.monitoring.warn('Default payment gateway is not available; top-ups will be rejected', {
        context: 'PaymentProviderFactory',
        data: { defaultGateway: gateway, available: this.availableGateways() },
      });
    }
    return gateway;
  }
}
