import { PaymentGatewayEntity } from '@modules/database/entities/payment-gateway.entity';
import { MonitoringService } from '@modules/monitoring';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { EntityManager, Repository } from 'typeorm';
import { defaultGatewayConfig, effectiveGatewayConfig, PaymentGatewayConfig } from './gateway-config';

export interface GatewaySettings {
  name: PaymentGateway;
  isActive: boolean;
  isDefault: boolean;
  displayName: string;
  sortOrder: number;
  /** The config code acts on: the stored one if valid, otherwise the defaults (see `storedConfigInvalid`). */
  config: PaymentGatewayConfig;
  /** The stored JSON, shown in the CMS editor. Empty when invalid: an old hand-made config may hold secrets. */
  storedConfig: Record<string, unknown>;
  storedConfigInvalid: boolean;
  updatedAt: Date;
}

/** What the first boot writes when the table is empty: today's env behaviour. */
export interface GatewaySeed {
  installed: PaymentGateway[];
  envDefault: PaymentGateway;
}

/** Other instances pick up a CMS change within this time; the instance that made it reloads at once. */
export const GATEWAY_SETTINGS_RELOAD_MS = 15_000;

const DISPLAY_NAMES: Record<PaymentGateway, string> = {
  [PaymentGateway.CASHFREE]: 'Cashfree',
  [PaymentGateway.RAZORPAY]: 'Razorpay',
  [PaymentGateway.DEMO]: 'Demo (simulated)',
};

/**
 * Gateway settings from Postgres, held in memory. Reads are synchronous (a top-up never waits on the database for
 * them); the snapshot is reloaded every GATEWAY_SETTINGS_RELOAD_MS and right after a CMS change on this instance.
 * The table is small, so a reload is one query; no Redis or pub/sub is needed.
 */
@Injectable()
export class PaymentGatewaySettingsService implements OnModuleInit, OnModuleDestroy {
  private snapshot = new Map<PaymentGateway, GatewaySettings>();
  private seed?: GatewaySeed;
  private timer?: NodeJS.Timeout;
  /** Invalid stored configs already reported, so a reload every 15 s doesn't repeat the warning. */
  private readonly reportedInvalid = new Set<string>();

  constructor(
    @InjectRepository(PaymentGatewayEntity) private readonly repo: Repository<PaymentGatewayEntity>,
    private readonly monitoring: MonitoringService,
  ) {}

  /** Called by PaymentProviderFactory's constructor, which knows which gateways have credentials. */
  useSeed(seed: GatewaySeed): void {
    this.seed = seed;
  }

  async onModuleInit(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => {
      this.refresh().catch((error) =>
        this.monitoring.error('Reloading payment gateway settings failed; keeping the previous ones', {
          context: PaymentGatewaySettingsService.name,
          error,
        }),
      );
    }, GATEWAY_SETTINGS_RELOAD_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Reloads from Postgres. Missing rows (first boot after the migration, a wiped database, or a table that already
   * held hand-made rows) are filled from the seed, and if no row is the default the env default becomes it, so
   * behaviour matches env until someone changes it in the CMS. Concurrent instances may both try: the insert ignores
   * conflicts and the default update is conditional, so exactly one set of rows and one default survive.
   */
  async refresh(): Promise<void> {
    let rows = await this.repo.find();
    if (this.seed && this.needsSeeding(rows)) {
      await this.bootstrap(this.seed, rows);
      rows = await this.repo.find();
    }
    this.snapshot = new Map(rows.map((row) => [row.name, this.toSettings(row)]));
  }

  all(): GatewaySettings[] {
    return [...this.snapshot.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  get(name: PaymentGateway): GatewaySettings | undefined {
    return this.snapshot.get(name);
  }

  /** The default gateway's name, or undefined before the first load. */
  defaultName(): PaymentGateway | undefined {
    return this.all().find((s) => s.isDefault)?.name;
  }

  /** Every row, locked in a fixed order: changes to gateways are serialised and can't deadlock each other. */
  lockAll(manager: EntityManager): Promise<PaymentGatewayEntity[]> {
    return manager
      .getRepository(PaymentGatewayEntity)
      .createQueryBuilder('g')
      .setLock('pessimistic_write')
      .orderBy('g.name', 'ASC')
      .getMany();
  }

  private needsSeeding(rows: PaymentGatewayEntity[]): boolean {
    const present = new Set(rows.map((row) => row.name));
    return Object.values(PaymentGateway).some((name) => !present.has(name)) || !rows.some((row) => row.isDefault);
  }

  private async bootstrap(seed: GatewaySeed, existing: PaymentGatewayEntity[]): Promise<void> {
    const present = new Set(existing.map((row) => row.name));
    const missing = Object.values(PaymentGateway)
      .map((name, index) => ({
        name,
        isActive: seed.installed.includes(name),
        isDefault: false,
        displayName: DISPLAY_NAMES[name],
        sortOrder: index,
        config: defaultGatewayConfig() as unknown as Record<string, unknown>,
      }))
      .filter((row) => !present.has(row.name));
    if (missing.length > 0) {
      await this.repo.createQueryBuilder().insert().into(PaymentGatewayEntity).values(missing).orIgnore().execute();
    }
    // Only when no gateway is the default yet; the partial unique index guarantees there is never more than one.
    await this.repo.query(
      `UPDATE payment_gateways SET "isDefault" = true
        WHERE name = $1 AND NOT EXISTS (SELECT 1 FROM payment_gateways WHERE "isDefault")`,
      [seed.envDefault],
    );
    this.monitoring.info('Payment gateway settings filled in from env', {
      context: PaymentGatewaySettingsService.name,
      data: { added: missing.map((row) => row.name), default: seed.envDefault, active: seed.installed },
    });
  }

  private toSettings(row: PaymentGatewayEntity): GatewaySettings {
    const { config, usedDefault } = effectiveGatewayConfig(row.name, row.config);
    const reportKey = `${row.name}:${row.updatedAt?.getTime()}`;
    if (usedDefault && !this.reportedInvalid.has(reportKey)) {
      this.reportedInvalid.add(reportKey);
      this.monitoring.warn('Stored payment gateway config is invalid; using defaults', {
        context: PaymentGatewaySettingsService.name,
        data: { gateway: row.name },
      });
    }
    return {
      name: row.name,
      isActive: row.isActive,
      isDefault: row.isDefault,
      displayName: row.displayName,
      sortOrder: row.sortOrder,
      config,
      storedConfig: usedDefault ? {} : (row.config ?? {}),
      storedConfigInvalid: usedDefault,
      updatedAt: row.updatedAt,
    };
  }
}
