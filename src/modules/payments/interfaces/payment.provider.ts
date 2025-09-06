import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';

export interface IPaymentProvider {
  createPayment<T>(createPaymentDto: CreatePaymentDto): Promise<T>;
  verifyPayment<T>(paymentId: string): Promise<T>;
  processWebhook<T>(webhookData: ProcessWebhookDto): Promise<T>;
  refundPayment<T>(paymentId: string, amount: number): Promise<T>;
}
