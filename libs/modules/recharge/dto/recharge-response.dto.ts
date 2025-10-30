import { RechargeStatus } from '../interfaces/recharge-provider.interface';

export class RechargeResponseDto {
  success: boolean;
  transactionId: string;
  providerReferenceId?: string;
  status: RechargeStatus;
  message: string;
  operatorTransactionId?: string;
  balance?: number;
  timestamp: Date;
  amount?: number;
  mobileNumber?: string;
  operatorName?: string;
}

export class NumberValidationResponseDto {
  valid: boolean;
  operatorId?: string;
  operatorName?: string;
  circleId?: string;
  circleName?: string;
  message?: string;
}

export class RechargeStatusResponseDto {
  transactionId: string;
  status: RechargeStatus;
  providerReferenceId?: string;
  operatorTransactionId?: string;
  message: string;
  timestamp: Date;
  amount?: number;
  mobileNumber?: string;
}
