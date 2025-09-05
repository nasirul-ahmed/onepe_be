import { Injectable } from '@nestjs/common';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { IPaymentProvider } from '../interfaces/payment.provider';

@Injectable()
export abstract class BasePaymentProvider implements IPaymentProvider {
  abstract createPayment(createPaymentDto: CreatePaymentDto): Promise<any>;
  abstract verifyPayment(paymentId: string): Promise<any>;
  abstract processWebhook(webhookData: ProcessWebhookDto): Promise<any>;
  abstract refundPayment(paymentId: string, amount: number): Promise<any>;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected validateWebhookSignature(signature: string, payload: any): boolean {
    // Base implementation - should be overridden by specific providers
    return true;
  }
}
