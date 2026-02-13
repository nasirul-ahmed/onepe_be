import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CacheService } from 'src/modules/cache/cache.service';
import { MonitoringService } from 'src/modules/monitoring';
import { Repository } from 'typeorm';
import { InvitationConfig } from '../../database/entities/invitation-config.entity';

@Injectable()
export class InvitationConfigService {
  private readonly CACHE_KEY = 'invitation:config';
  private readonly CACHE_TTL = 300;

  constructor(
    @InjectRepository(InvitationConfig)
    private readonly configRepository: Repository<InvitationConfig>,
    private readonly monitoringService: MonitoringService,
    private readonly cacheService: CacheService,
  ) {}

  async getConfig(): Promise<Record<string, any>> {
    const cached = await this.cacheService.getCache(this.CACHE_KEY);

    if (cached) return cached;

    const configs = await this.configRepository.find({ where: { isActive: true } });
    const configObject = configs.reduce((acc, config) => {
      acc[config.key] = config.getParsedValue();
      return acc;
    }, {});

    const defaultConfig = this.getDefaultConfig();
    const mergedConfig = { ...defaultConfig, ...configObject };

    await this.cacheService.setCache({ key: this.CACHE_KEY, data: mergedConfig, expire: this.CACHE_TTL });
    return mergedConfig;
  }

  private getDefaultConfig(): Record<string, any> {
    return {
      INVITATION_EXPIRY_DAYS: 7,
      INVITER_REWARD_AMOUNT: 100,
      INVITEE_REWARD_AMOUNT: 50,
      REWARD_CURRENCY: 'INR',
      MAX_INVITATIONS_PER_USER: 50,
      ALLOW_EMAIL_INVITES: true,
      ALLOW_PHONE_INVITES: true,
      AUTO_APPROVE_REWARDS: true,
    };
  }

  async getConfigValue<T>(key: string, defaultValue?: T): Promise<T> {
    const config = await this.getConfig();
    return config[key] ?? defaultValue;
  }

  async updateConfig(key: string, value: any, type: string = 'string', userId?: string): Promise<void> {
    let config = await this.configRepository.findOne({ where: { key } });
    const stringValue = typeof value === 'string' ? value : JSON.stringify(value);

    if (config) {
      config.value = stringValue;
      config.type = type;
      config.updatedBy = userId;
    } else {
      config = this.configRepository.create({
        key,
        value: stringValue,
        type,
        description: `Configuration for ${key}`,
        isActive: true,
        updatedBy: userId,
      });
    }

    await this.configRepository.save(config);
    await this.cacheService.delCache(this.CACHE_KEY);
  }
}
