import { CacheService } from '@modules/cache/cache.service';
import { Injectable } from '@nestjs/common';
import {
  FetchBillRequest,
  IBillProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderStatus,
  ProviderStatusRequest,
  ServiceProviderConfig,
} from '../interfaces/provider.interface';
import { BaseServiceProvider } from './base.provider';
import { DEMO_BILLERS, demoBill } from './demo-bills';

const DEMO_TTL_SECONDS = 3600;

/**
 * Deterministic demo outcomes, chosen by the last digit of the target (mobile) number, so every path of
 * the recharge pipeline can be demoed and tested on purpose. Any other digit keeps the random behaviour
 * driven by DEMO_SUCCESS_RATE.
 */
export type DemoScenario = 'success' | 'failed' | 'pending_then_success' | 'pending_then_failed' | 'provider_error';

export const DEMO_SCENARIO_BY_LAST_DIGIT: Readonly<Record<string, DemoScenario>> = {
  '1': 'success',
  '2': 'failed',
  '3': 'pending_then_success', // resolved by the status poller
  '4': 'pending_then_failed', // resolved by the status poller
  '5': 'provider_error', // the call throws with no reference id: the order is parked, funds stay held
};

/** What a pending demo order turns into on its next status check; stored in the cached response's `raw`. */
type PendingResolution = ProviderStatus.SUCCESS | ProviderStatus.FAILED;

@Injectable()
export class DemoProvider extends BaseServiceProvider implements IBillProvider {
  constructor(private readonly cacheService: CacheService) {
    super({ name: 'Demo Provider', timeout: 5000, enabled: true } as ServiceProviderConfig);
  }

  getId(): string {
    return 'DEMO';
  }

  supports(_operatorId: string): boolean {
    return true;
  } // demo supports all

  handles(): boolean {
    return true;
  }

  listBillers() {
    return Promise.resolve(DEMO_BILLERS);
  }

  async fetchBill(request: FetchBillRequest) {
    await this.delay(400); // simulate network
    return demoBill(request);
  }

  async processRequest(req: ProviderRequest): Promise<ProviderResponse> {
    await this.delay(1000); // simulate network

    switch (DEMO_SCENARIO_BY_LAST_DIGIT[String(req.targetIdentifier ?? '').slice(-1)]) {
      case 'success':
        return this.succeed(req);
      case 'failed':
        return this.fail('Demo: operator rejected the recharge');
      case 'pending_then_success':
        return this.pend(ProviderStatus.SUCCESS);
      case 'pending_then_failed':
        return this.pend(ProviderStatus.FAILED);
      case 'provider_error':
        throw new Error('Demo: provider unreachable');
      default:
        return this.randomOutcome(req);
    }
  }

  async checkStatus(req: ProviderStatusRequest): Promise<ProviderResponse> {
    await this.delay(500);

    const key = this.cacheKey(req.providerReferenceId);
    const stored = await this.cacheService.getCache<ProviderResponse>(key);
    if (!stored) {
      // "Not found" is not "failed": the request may have reached the provider anyway. Unknown keeps the hold;
      // the poller retries and then parks the order for a person (the contract on IServiceProvider.checkStatus).
      return {
        status: ProviderStatus.PENDING,
        message: 'Transaction not found at provider — outcome unknown',
        raw: {},
      };
    }

    if (stored.status !== ProviderStatus.PENDING) return stored;

    const resolvesTo = stored.raw?.resolvesTo as PendingResolution | undefined;
    // Deterministic scenarios resolve on the first poll; random ones resolve to success 70% of the time.
    const next = resolvesTo ?? (Math.random() > 0.3 ? ProviderStatus.SUCCESS : undefined);
    if (!next) return stored;

    const resolved: ProviderResponse = {
      ...stored,
      status: next,
      success: next === ProviderStatus.SUCCESS,
      message:
        next === ProviderStatus.SUCCESS ? 'Recharge confirmed by operator' : 'Demo: operator declined after pending',
    };
    await this.cacheService.setCache({ key, data: resolved, expire: DEMO_TTL_SECONDS });
    return resolved;
  }

  private async randomOutcome(req: ProviderRequest): Promise<ProviderResponse> {
    const successRate = parseInt(process.env.DEMO_SUCCESS_RATE ?? '80', 10);
    const roll = Math.random() * 100;

    if (roll < successRate) return this.succeed(req);
    // Simulate PENDING ~10% of the time, FAILED the rest
    if (roll < successRate + 10) return this.pend();

    const reasons = [
      'Operator service temporarily unavailable',
      'Invalid amount for this operator',
      'Network timeout at operator end',
    ];
    return this.fail(reasons[Math.floor(Math.random() * reasons.length)]);
  }

  private async succeed(req: ProviderRequest): Promise<ProviderResponse> {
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
      key: this.cacheKey(providerReferenceId),
      data: response,
      expire: DEMO_TTL_SECONDS,
    });
    return response;
  }

  private async pend(resolvesTo?: PendingResolution): Promise<ProviderResponse> {
    const providerReferenceId = `DEMO_PEND_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const response: ProviderResponse = {
      status: ProviderStatus.PENDING,
      providerReferenceId,
      message: 'Request accepted, awaiting operator confirmation',
      raw: { demo: true, pendingAt: new Date().toISOString(), ...(resolvesTo && { resolvesTo }) },
    };
    await this.cacheService.setCache({
      key: this.cacheKey(providerReferenceId),
      data: response,
      expire: DEMO_TTL_SECONDS,
    });
    return response;
  }

  private fail(message: string): ProviderResponse {
    return { status: ProviderStatus.FAILED, message, raw: { demo: true, failedAt: new Date().toISOString() } };
  }

  private cacheKey(providerReferenceId: string): string {
    return `demo:order:${providerReferenceId}`;
  }
}
