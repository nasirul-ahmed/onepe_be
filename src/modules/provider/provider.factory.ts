import { MonitoringService } from '@monitoring';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { IServiceProvider } from './interfaces/provider.interface';
import { ProviderStatsService } from './provider-stats.service';
import { DemoProvider } from './providers/demo.provider';

@Injectable()
export class ProviderFactory implements OnModuleInit {
  private leaderId: string;
  private readonly providerRegistry = new Map<string, IServiceProvider>();

  constructor(
    private readonly monitor: MonitoringService,
    private readonly demoProvider: DemoProvider,
    private readonly stats: ProviderStatsService,
  ) {}

  async onModuleInit() {
    // this.register(PDRS);
    this.register(this.demoProvider);

    await this.refreshLeader();
    this.monitor.debug(`Provider leader on start: ${this.leaderId}`);
  }

  private register(provider: IServiceProvider) {
    this.providerRegistry.set(provider.getId(), provider);
  }

  async refreshLeader(): Promise<void> {
    const ids = [...this.providerRegistry.keys()];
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
