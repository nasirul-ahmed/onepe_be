import { RechargeProviderEntity } from '@modules/database/entities/recharge-provider.entity';
import { MonitoringService } from '@monitoring';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

export interface RechargeProviderSettings {
  code: string;
  displayName: string;
  isActive: boolean;
  priority: number;
  updatedAt: Date;
}

/** Same cadence as the gateway settings: other instances see a CMS change within this time. */
export const PROVIDER_SETTINGS_RELOAD_MS = 15_000;

/**
 * Recharge-provider settings from Postgres, held in memory so picking a provider never waits on the database.
 * ProviderFactory starts it with the codes of the adapters it registered; those seed the table on first boot
 * (switched on, equal priority), which is exactly today's behaviour.
 */
@Injectable()
export class RechargeProviderSettingsService implements OnModuleDestroy {
  private snapshot = new Map<string, RechargeProviderSettings>();
  private seedCodes: string[] = [];
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(RechargeProviderEntity) private readonly repo: Repository<RechargeProviderEntity>,
    private readonly monitor: MonitoringService,
  ) {}

  async start(registeredCodes: string[]): Promise<void> {
    this.seedCodes = registeredCodes;
    await this.refresh();
    this.timer = setInterval(() => {
      this.refresh().catch((error) =>
        this.monitor.error('Reloading recharge provider settings failed; keeping the previous ones', {
          context: RechargeProviderSettingsService.name,
          error,
        }),
      );
    }, PROVIDER_SETTINGS_RELOAD_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Reloads from Postgres. A registered adapter without a row gets one (switched on), so adding adapter code needs no
   * manual SQL; rows whose adapter no longer exists stay and are shown as "not installed" in the CMS.
   */
  async refresh(): Promise<void> {
    let rows = await this.repo.find();
    const missing = this.seedCodes.filter((code) => !rows.some((r) => r.code === code));
    if (missing.length) {
      await this.repo
        .createQueryBuilder()
        .insert()
        .into(RechargeProviderEntity)
        .values(missing.map((code) => ({ code, displayName: code, isActive: true, priority: 100 })))
        .orIgnore()
        .execute();
      rows = await this.repo.find();
    }
    this.snapshot = new Map(
      rows.map((r) => [
        r.code,
        {
          code: r.code,
          displayName: r.displayName,
          isActive: r.isActive,
          priority: r.priority,
          updatedAt: r.updatedAt,
        },
      ]),
    );
  }

  all(): RechargeProviderSettings[] {
    return [...this.snapshot.values()].sort((a, b) => a.priority - b.priority || a.code.localeCompare(b.code));
  }

  get(code: string): RechargeProviderSettings | undefined {
    return this.snapshot.get(code);
  }

  lockOne(manager: EntityManager, code: string): Promise<RechargeProviderEntity | null> {
    return manager
      .getRepository(RechargeProviderEntity)
      .createQueryBuilder('p')
      .setLock('pessimistic_write')
      .where('p.code = :code', { code })
      .getOne();
  }
}
