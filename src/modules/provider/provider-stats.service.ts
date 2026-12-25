import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { InjectRedis, Redis, RedisDatabase } from '@onepe/redis';

const WINDOW_SECONDS = 60 * 60 * 24; // 24h rolling window
const STATS_KEY = (providerId: string) => `provider:stats:${providerId}`;

export interface ProviderStats {
  providerId: string;
  attempts: number;
  successes: number;
  successRate: number; // 0–100
}

@Injectable()
export class ProviderStatsService {
  constructor(
    private readonly monitor: MonitoringService,
    @InjectRedis(RedisDatabase.DEFAULT) public readonly redis: Redis,
  ) {}

  async recordSuccess(providerId: string): Promise<void> {
    const key = STATS_KEY(providerId);
    await this.redis
      .multi()
      .hincrby(key, 'attempts', 1)
      .hincrby(key, 'successes', 1)
      .expire(key, WINDOW_SECONDS) // was 0, which deleted the counters on every success
      .exec();
  }

  async recordFailure(providerId: string): Promise<void> {
    const key = STATS_KEY(providerId);
    await this.redis.multi().hincrby(key, 'attempts', 1).expire(key, WINDOW_SECONDS).exec();
  }

  async getStats(providerId: string): Promise<ProviderStats> {
    const raw = await this.redis.hgetall(STATS_KEY(providerId));

    const attempts = parseInt(raw?.attempts ?? '0', 10);
    const successes = parseInt(raw?.successes ?? '0', 10);
    const successRate = attempts === 0 ? 100 : Math.round((successes / attempts) * 100);

    return { providerId, attempts, successes, successRate };
  }

  async getAllStats(providerIds: string[]): Promise<ProviderStats[]> {
    return Promise.all(providerIds.map((id) => this.getStats(id)));
  }

  // Returns providerId with highest success rate
  // Falls back to first provider if all are equal / no data yet
  async getLeaderId(providerIds: string[]): Promise<string> {
    const stats = await this.getAllStats(providerIds);
    const leaderId = stats.reduce((best, current) =>
      current.successRate > best.successRate ? current : best,
    ).providerId;

    this.monitor.info('[ProviderLeader] ', {
      data: { leaderId, ...stats.find((s) => s.providerId === leaderId) },
    });
    return leaderId;
  }
}
