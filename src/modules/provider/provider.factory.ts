import { AppConfigService } from '@configuration/app';
import { ServiceType } from '@modules/database/entities/service-order.entity';
import { MonitoringService } from '@monitoring';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { isDevOnlyEnv } from '@shared/helpers/environment';
import { IBillProvider, IServiceProvider, isBillProvider } from './interfaces/provider.interface';
import { ProviderStatsService } from './provider-stats.service';
import { DemoProvider } from './providers/demo.provider';
import { RechargeProviderSettingsService } from './recharge-provider-settings.service';

@Injectable()
export class ProviderFactory implements OnModuleInit {
  private leaderId: string;
  private readonly providerRegistry = new Map<string, IServiceProvider>();

  constructor(
    private readonly monitor: MonitoringService,
    private readonly demoProvider: DemoProvider,
    private readonly stats: ProviderStatsService,
    private readonly settings: RechargeProviderSettingsService,
    private readonly appConfig: AppConfigService,
  ) {}

  async onModuleInit() {
    // Real providers are registered here. The demo one invents outcomes, so it must never take a real customer's money:
    // it exists only when NODE_ENV is development or test (an allowlist, like the demo payment gateway).
    if (isDevOnlyEnv(this.appConfig.env)) this.register(this.demoProvider);
    // Phase C: on/off and priority come from the CMS; registered adapters seed the table on first boot.
    await this.settings.start([...this.providerRegistry.keys()]);

    if (!this.providerRegistry.size) {
      this.monitor.error('No recharge provider is installed: every recharge will be refused before any money is held');
      return;
    }
    await this.refreshLeader();
    this.monitor.debug(`Provider leader on start: ${this.leaderId}`);
  }

  private register(provider: IServiceProvider) {
    this.providerRegistry.set(provider.getId(), provider);
  }

  async refreshLeader(): Promise<void> {
    const ids = [...this.providerRegistry.keys()];
    if (!ids.length) return;
    this.leaderId = await this.stats.getLeaderId(ids);
  }

  // For now always returns DEMO since we only — swap logic here when real providers come
  resolve(_providerId?: string): IServiceProvider {
    // When you have multiple real providers you can add
    // operator-specific routing here before falling back to leader
    const provider = this.providerRegistry.get(_providerId ?? this.leaderId) ?? [...this.providerRegistry.values()][0];
    if (!provider) throw new Error('No provider available');
    return provider;
  }

  /**
   * The provider for a NEW order of this kind: able to handle it, registered and switched on in the CMS, lowest priority number first; among
   * equals, the one with the best recent success rate. Undefined when none is left. A bill can only be paid by the
   * provider that listed its biller: pass that provider's code as `only`.
   * Orders already taken never come through here: status checks use find() with the order's own providerId.
   */
  forNewOrder(serviceType = ServiceType.MOBILE_RECHARGE, only?: string): IServiceProvider | undefined {
    const candidates = this.settings
      .all()
      .filter(
        (s) => s.isActive && this.providerRegistry.get(s.code)?.handles(serviceType) && (!only || s.code === only),
      );
    if (!candidates.length) return undefined;
    const top = candidates.filter((s) => s.priority === candidates[0].priority);
    const chosen = top.find((s) => s.code === this.leaderId) ?? top[0];
    return this.providerRegistry.get(chosen.code);
  }

  /** Whether a new order could start right now; checked before any money is held. */
  canTakeNewOrders(serviceType = ServiceType.MOBILE_RECHARGE, only?: string): boolean {
    return this.forNewOrder(serviceType, only) !== undefined;
  }

  billProviders(): IBillProvider[] {
    return this.getAll().filter(isBillProvider);
  }

  billProvider(code: string): IBillProvider | undefined {
    return this.billProviders().find((p) => p.getId() === code);
  }

  isRegistered(code: string): boolean {
    return this.providerRegistry.has(code);
  }

  /**
   * Exact lookup, no fallback. Status checks must ask the provider that took the order: another provider would
   * answer "not found", and treating that as FAILED would release funds for a recharge that was delivered.
   */
  find(providerId: string): IServiceProvider | undefined {
    return this.providerRegistry.get(providerId);
  }

  getAll(): IServiceProvider[] {
    return [...this.providerRegistry.values()];
  }
}
