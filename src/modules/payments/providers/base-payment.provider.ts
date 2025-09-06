import { Injectable } from '@nestjs/common';
import { HttpRequest, IHttpRequestOptions, IHttpResponse } from '@shared/http-request';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';
import { IPaymentProvider } from '../interfaces/payment.provider';

@Injectable()
export abstract class BasePaymentProvider implements IPaymentProvider {
  abstract createPayment<T>(createPaymentDto: CreatePaymentDto): Promise<T>;
  abstract verifyPayment<T>(paymentId: string): Promise<T>;
  abstract processWebhook<T>(webhookData: ProcessWebhookDto): Promise<T>;
  abstract refundPayment<T>(paymentId: string, amount: number): Promise<T>;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected validateWebhookSignature(signature: string, payload: any): boolean {
    // Base implementation - should be overridden by specific providers
    return true;
  }

  protected async requestJson<Body, Response>(input: {
    httpRequestOptions: IHttpRequestOptions<Body>;
  }): Promise<IHttpResponse<Response>> {
    const { httpRequestOptions } = input;
    httpRequestOptions.addHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });

    return HttpRequest.execute<Body, Response>(httpRequestOptions);
  }
}
