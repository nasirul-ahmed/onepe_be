import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { CreateOrderDto } from '../dto/create-payment.dto';

export interface CreateOrderResult {
  gatewayOrderId: string;
  amount: number;
  currency: string;
  clientMeta: Record<string, unknown>;
}

export interface WebhookResult {
  gatewayPaymentId: string;
  gatewayOrderId: string;
  amount: number;
  status: PaymentStatus;
}

export interface IPaymentProvider {
  readonly gateway: PaymentGateway;

  createOrder(dto: CreateOrderDto): Promise<CreateOrderResult>;
  verifyWebhookSignature(signature: string, rawBody: string, timestamp?: string): boolean;
  processWebhook(payload: unknown): WebhookResult;
}
