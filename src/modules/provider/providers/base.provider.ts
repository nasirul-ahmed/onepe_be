import { ServiceType } from '@modules/database/entities/service-order.entity';
import { Logger } from '@nestjs/common';
import {
  IServiceProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderStatus,
  ProviderStatusRequest,
  ServiceProviderConfig,
} from '../interfaces/provider.interface';

export abstract class BaseServiceProvider implements IServiceProvider {
  protected readonly logger = new Logger(this.constructor.name);
  protected config: ServiceProviderConfig;

  constructor(config: ServiceProviderConfig) {
    this.config = config;
    this.logger.log(`Initializing ${this.getId()} provider`);
  }

  abstract getId(): string;
  abstract processRequest(request: ProviderRequest): Promise<ProviderResponse>;
  abstract checkStatus(request: ProviderStatusRequest): Promise<ProviderResponse>;
  abstract supports(operatorId: string): boolean;
  abstract handles(serviceType: ServiceType): boolean;

  protected createSuccessResponse(
    providerReferenceId: string,
    operatorTransactionId?: string,
    message = 'Recharge successful',
  ): ProviderResponse {
    return {
      success: true, // means "provider accepted the request", NOT "recharge completed"
      providerReferenceId,
      status: ProviderStatus.SUCCESS,
      message,
      operatorReferenceId: operatorTransactionId,
      timestamp: new Date(),
    };
  }

  protected createFailureResponse(message: string, status = ProviderStatus.FAILED): ProviderResponse {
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
  ): ProviderResponse {
    return {
      success: true,
      providerReferenceId,
      status: ProviderStatus.PENDING,
      message,
      timestamp: new Date(),
    };
  }

  protected async delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  protected generateReferenceId(): string {
    return `${this.getId().toUpperCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  }
}
