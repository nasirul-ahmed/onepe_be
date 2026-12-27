import { HttpRequest, IHttpRequestOptions, IHttpResponse } from '@http-request';
import { Injectable } from '@nestjs/common';
import { PaymentGateway } from '@shared/enums/payment.enum';
import * as crypto from 'crypto';
import {
  CreateOrderResult,
  CreatePayment,
  GatewayOrderState,
  IPaymentProvider,
  WebhookResult,
} from '../interfaces/payment-provider.interface';

@Injectable()
export abstract class BasePaymentProvider implements IPaymentProvider {
  abstract readonly gateway: PaymentGateway;

  abstract createOrder(createPaymentDto: CreatePayment): Promise<CreateOrderResult>;
  abstract fetchOrderState(gatewayOrderId: string): Promise<GatewayOrderState>;
  abstract verifyWebhookSignature(
    signature: string,
    rawBody: Buffer<ArrayBufferLike>,
    timestamp?: string,
    eventId?: string,
  ): boolean;
  abstract processWebhook(webhookData: unknown): WebhookResult | null;

  protected hmac(secret: string, data: Buffer<ArrayBufferLike> | string, digest: 'hex' | 'base64' = 'hex'): string {
    return crypto.createHmac('sha256', secret).update(data).digest(digest);
  }

  protected safeCompare(a: string, b: string): boolean {
    try {
      return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
    } catch {
      return false; // different lengths
    }
  }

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
