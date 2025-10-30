export interface RechargeProviderConfig {
  name: string;
  apiUrl: string;
  apiKey: string;
  timeout: number;
  enabled: boolean;
}

export interface RechargeRequest {
  mobileNumber: string;
  operatorId: string;
  circleId: string;
  amount: number;
  planId?: string;
  userId: string;
  transactionId: string;
}

export interface RechargeResponse {
  success: boolean;
  providerReferenceId?: string;
  status: RechargeStatus;
  message: string;
  operatorTransactionId?: string;
  balance?: number;
  timestamp: Date;
}

export interface NumberValidationRequest {
  mobileNumber: string;
  operatorId?: string;
}

export interface NumberValidationResponse {
  valid: boolean;
  operatorId?: string;
  operatorName?: string;
  circleId?: string;
  circleName?: string;
  message?: string;
}

export interface RechargeStatusRequest {
  providerReferenceId: string;
  transactionId: string;
}

export enum RechargeStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
  REFUNDED = 'refunded',
  PROCESSING = 'processing',
}

export interface IRechargeProvider {
  getName(): string;
  validateNumber(request: NumberValidationRequest): Promise<NumberValidationResponse>;
  processRecharge(request: RechargeRequest): Promise<RechargeResponse>;
  checkStatus(request: RechargeStatusRequest): Promise<RechargeResponse>;
  isOperatorSupported(operatorId: string): boolean;
}
