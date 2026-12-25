import { RechargeProviderEntity } from '@modules/database/entities/recharge-provider.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ClientError } from '@shared/errors/client/client.error';
import { EntityManager } from 'typeorm';
import { ProviderStatsService } from './provider-stats.service';
import { ProviderFactory } from './provider.factory';
import { RechargeProviderSettingsService } from './recharge-provider-settings.service';

export interface RechargeProviderPatch {
  isActive?: boolean;
  displayName?: string;
  priority?: number;
}

/**
 * CMS view and changes for recharge providers. Switching a provider off only stops new orders; orders it already took
 * keep polling it (ProviderFactory.find). Switching every provider off pauses recharges, refused before any money is
 * held, which is allowed on purpose as an emergency stop.
 */
@Injectable()
export class RechargeProviderAdminService {
  constructor(
    private readonly settings: RechargeProviderSettingsService,
    private readonly factory: ProviderFactory,
    private readonly stats: ProviderStatsService,
  ) {}

  async list() {
    const settings = this.settings.all();
    const stats = await this.stats.getAllStats(settings.map((s) => s.code));
    const chosen = this.factory.forNewOrder()?.getId() ?? null;
    return settings.map((s, i) => ({
      ...s,
      installed: this.factory.isRegistered(s.code),
      takesNewOrders: s.code === chosen,
      stats: stats[i],
    }));
  }

  async update(code: string, patch: RechargeProviderPatch, m: EntityManager) {
    const row = await this.settings.lockOne(m, code);
    if (!row) {
      throw new ClientError({
        context: RechargeProviderAdminService.name,
        code: ErrorCodes.CMS_ENTITY_NOT_FOUND,
        httpCode: HttpStatus.NOT_FOUND,
        message: 'Not found',
      });
    }
    if (patch.isActive === true && !this.factory.isRegistered(code)) {
      throw new ClientError({
        context: RechargeProviderAdminService.name,
        code: ErrorCodes.CMS_PAYMENT_CONFIG_RULE,
        httpCode: HttpStatus.CONFLICT,
        message: `${code} has no adapter in this backend, so it can't be switched on`,
      });
    }
    const before = structuredClone(row);
    const changes: Partial<RechargeProviderEntity> = {};
    if (patch.isActive !== undefined) changes.isActive = patch.isActive;
    if (patch.displayName !== undefined) changes.displayName = patch.displayName;
    if (patch.priority !== undefined) changes.priority = patch.priority;
    if (Object.keys(changes).length) await m.getRepository(RechargeProviderEntity).update({ id: row.id }, changes);
    const after = await this.settings.lockOne(m, code);
    return { before, after };
  }
}
