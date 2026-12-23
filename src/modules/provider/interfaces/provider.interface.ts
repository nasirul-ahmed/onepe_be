export interface ServiceProviderConfig {
  name: string;
  apiUrl: string;
  apiKey: string;
  timeout: number;
  enabled: boolean;
}

export enum ProviderStatus {
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  PENDING = 'PENDING',
}

export interface ProviderRequest {
  orderId: string; // your SO_{uuid} — idempotency key to provider
  targetIdentifier: string; // mobile / vehicle no / consumer no
  amount: number;
  operatorId?: string;
  metadata?: Record<string, any>;
}

export interface ProviderResponse {
  success?: boolean;
  status: ProviderStatus;
  providerReferenceId?: string; // their transaction ID
  operatorReferenceId?: string; // telecom operator's own ID
  message: string;
  raw?: Record<string, any>; // full provider JSON — stored as providerRaw
  timestamp?: Date | string;
}

export interface ProviderStatusRequest {
  orderId: string;
  providerReferenceId: string;
}

export interface IServiceProvider {
  getId(): string; // 'DEMO' | 'AGGREGATOR_A'
  supports(operatorId: string): boolean;
  processRequest(req: ProviderRequest): Promise<ProviderResponse>;
  /**
   * FAILED only when the provider definitively says the recharge failed. "Not found", a lookup error or anything
   * ambiguous must be PENDING (or throw): FAILED releases the user's funds, and if the recharge was in fact delivered
   * that is a free recharge.
   */
  checkStatus(req: ProviderStatusRequest): Promise<ProviderResponse>;
}
