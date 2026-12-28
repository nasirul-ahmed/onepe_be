import type { BillDetail } from '@modules/database/entities/bill-quote.entity';
import type { Biller } from '@modules/database/entities/biller.entity';
import type { ServiceType } from '@modules/database/entities/service-order.entity';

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
  /** Which kinds of order this provider can take. An order is only ever sent to a provider that says yes. */
  handles(serviceType: ServiceType): boolean;
  processRequest(req: ProviderRequest): Promise<ProviderResponse>;
  /**
   * FAILED only when the provider definitively says the recharge failed. "Not found", a lookup error or anything
   * ambiguous must be PENDING (or throw): FAILED releases the user's funds, and if the recharge was in fact delivered
   * that is a free recharge.
   */
  checkStatus(req: ProviderStatusRequest): Promise<ProviderResponse>;
}

export type BillerListing = Pick<Biller, 'code' | 'name' | 'category' | 'region' | 'fields' | 'amountMode'>;

export interface FetchBillRequest {
  billerCode: string;
  customerNumber: string;
  inputs: Record<string, string>;
}

/** Amounts in rupees. `found: false` covers both an unknown number and nothing to pay. */
export type FetchedBill =
  | { found: false }
  | {
      found: true;
      customerName: string | null;
      /** Null when one bill may be paid more than once (a credit card, or a top-up like DTH). */
      billNumber: string | null;
      /** YYYY-MM-DD */
      dueDate: string | null;
      amount: number | null;
      minAmount: number;
      maxAmount: number;
      details: BillDetail[];
    };

/** A provider that also knows bills. Payments go through processRequest and checkStatus like any other order. */
export interface IBillProvider extends IServiceProvider {
  /** Called once a day. */
  listBillers(): Promise<BillerListing[]>;
  /** Throw when the biller can't be reached; never answer "not found" for that. */
  fetchBill(request: FetchBillRequest): Promise<FetchedBill>;
}

export const isBillProvider = (provider: IServiceProvider): provider is IBillProvider =>
  'listBillers' in provider && 'fetchBill' in provider;
