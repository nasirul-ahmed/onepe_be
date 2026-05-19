import { CacheService } from '@modules/cache/cache.service';
import { Injectable } from '@nestjs/common';
import {
  IServiceProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderStatus,
  ProviderStatusRequest,
  ServiceProviderConfig,
} from '../interfaces/provider.interface';
import { BaseServiceProvider } from './base.provider';

const DEMO_TTL_SECONDS = 3600;

@Injectable()
export class DemoProvider extends BaseServiceProvider implements IServiceProvider {
  constructor(private readonly cacheService: CacheService) {
    super({ name: 'Demo Provider', timeout: 5000, enabled: true } as ServiceProviderConfig);
  }

  getId(): string {
    return 'DEMO';
  }

  supports(_operatorId: string): boolean {
    return true;
  } // demo supports all

  async processRequest(req: ProviderRequest): Promise<ProviderResponse> {
    await this.delay(1000); // simulate network

    const successRate = parseInt(process.env.DEMO_SUCCESS_RATE ?? '80', 10);
    const roll = Math.random() * 100;

    if (roll < successRate) {
      const providerReferenceId = `DEMO_${Date.now()}_${req.orderId.slice(-6)}`;
      const response: ProviderResponse = {
        success: true,
        status: ProviderStatus.SUCCESS,
        providerReferenceId,
        operatorReferenceId: `OPR_${Date.now()}`,
        message: 'Recharge successful',
        raw: { demo: true, orderId: req.orderId, processedAt: new Date().toISOString() },
        timestamp: new Date(),
      };

      await this.cacheService.setCache({
        key: `demo:order:${providerReferenceId}`,
        data: response,
        expire: DEMO_TTL_SECONDS,
      });

      return response;
    }

    // Simulate PENDING ~10% of the time, FAILED the rest
    if (roll < successRate + 10) {
      const providerReferenceId = `DEMO_PEND_${Date.now()}`;
      const response: ProviderResponse = {
        status: ProviderStatus.PENDING,
        providerReferenceId,
        message: 'Request accepted, awaiting operator confirmation',
        raw: { demo: true, pendingAt: new Date().toISOString() },
      };
      await this.cacheService.setCache({
        key: `demo:order:${providerReferenceId}`,
        data: response,
        expire: DEMO_TTL_SECONDS,
      });
      return response;
    }

    const reasons = [
      'Operator service temporarily unavailable',
      'Invalid amount for this operator',
      'Network timeout at operator end',
    ];
    return {
      status: ProviderStatus.FAILED,
      message: reasons[Math.floor(Math.random() * reasons.length)],
      raw: { demo: true, failedAt: new Date().toISOString() },
    };
  }

  async checkStatus(req: ProviderStatusRequest): Promise<ProviderResponse> {
    await this.delay(500);

    const stored = await this.cacheService.getCache<ProviderResponse>(`demo:order:${req.providerReferenceId}`);
    if (!stored) {
      return {
        status: ProviderStatus.FAILED,
        message: 'Transaction not found at provider',
        raw: {},
      };
    }

    // Simulate: 70% chance pending resolves to success on poll
    if (stored.status === ProviderStatus.PENDING && Math.random() > 0.3) {
      stored.status = ProviderStatus.SUCCESS;
      stored.message = 'Recharge confirmed by operator';
      await this.cacheService.setCache({
        key: `demo:order:${req.providerReferenceId}`,
        data: stored,
        expire: DEMO_TTL_SECONDS,
      });
    }

    return stored;
  }
}
