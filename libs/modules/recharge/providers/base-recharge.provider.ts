import { Logger } from '@nestjs/common';
import {
  IRechargeProvider,
  NumberValidationRequest,
  NumberValidationResponse,
  RechargeProviderConfig,
  RechargeRequest,
  RechargeResponse,
  RechargeStatus,
  RechargeStatusRequest,
} from '../interfaces/recharge-provider.interface';

export abstract class BaseRechargeProvider implements IRechargeProvider {
  protected readonly logger = new Logger(this.constructor.name);
  protected config: RechargeProviderConfig;

  constructor(config: RechargeProviderConfig) {
    this.config = config;
    this.logger.log(`Initializing ${this.getName()} provider`);
  }

  abstract getName(): string;
  abstract validateNumber(request: NumberValidationRequest): Promise<NumberValidationResponse>;
  abstract processRecharge(request: RechargeRequest): Promise<RechargeResponse>;
  abstract checkStatus(request: RechargeStatusRequest): Promise<RechargeResponse>;
  abstract isOperatorSupported(operatorId: string): boolean;

  protected createSuccessResponse(
    providerReferenceId: string,
    operatorTransactionId?: string,
    message = 'Recharge successful',
  ): RechargeResponse {
    return {
      success: true, // means "provider accepted the request", NOT "recharge completed"
      providerReferenceId,
      status: RechargeStatus.SUCCESS,
      message,
      operatorTransactionId,
      timestamp: new Date(),
    };
  }

  protected createFailureResponse(message: string, status = RechargeStatus.FAILED): RechargeResponse {
    return {
      success: false,
      status,
      message,
      timestamp: new Date(),
    };
  }

  protected createPendingResponse(
    providerReferenceId: string,
    message = 'Recharge is being processed',
  ): RechargeResponse {
    return {
      success: true,
      providerReferenceId,
      status: RechargeStatus.PENDING,
      message,
      timestamp: new Date(),
    };
  }

  protected async delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  protected generateReferenceId(): string {
    return `${this.getName().toUpperCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  }
}
