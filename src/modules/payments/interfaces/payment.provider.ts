import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';

export interface IPaymentProvider {
  createPayment(createPaymentDto: CreatePaymentDto): Promise<any>;
  verifyPayment(paymentId: string): Promise<any>;
  processWebhook(webhookData: ProcessWebhookDto): Promise<any>;
  refundPayment(paymentId: string, amount: number): Promise<any>;
}
