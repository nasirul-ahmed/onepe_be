import { Injectable } from '@nestjs/common';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { PaymentProviderFactory } from '../factories/payment-provider.factory';
import { GatewayResponseHandler } from '../handlers/gateway-response.handler';

@Injectable()
export class PaymentOperationsStrategy {
  constructor(
    private readonly providerFactory: PaymentProviderFactory,
    private readonly responseHandler: GatewayResponseHandler,
  ) {}

  async createPayment(createPaymentDto: CreatePaymentDto) {
    const provider = this.providerFactory.getProvider(createPaymentDto.gateway);
    const response = await provider.createPayment<any>(createPaymentDto);
    return this.responseHandler.extractPaymentInfo(createPaymentDto.gateway, response);
  }

  async processWebhook(gateway: PaymentGateway, webhookData: any) {
    const provider = this.providerFactory.getProvider(gateway);
    const processedWebhook = await provider.processWebhook<any>(webhookData);
    return this.responseHandler.extractWebhookInfo(gateway, processedWebhook);
  }

  async processRefund(gateway: PaymentGateway, gatewayPaymentId: string, amount: number) {
    const provider = this.providerFactory.getProvider(gateway);
    return await provider.refundPayment<any>(gatewayPaymentId, amount);
  }

  async verifyPayment(gateway: PaymentGateway, paymentId: string) {
    const provider = this.providerFactory.getProvider(gateway);
    return await provider.verifyPayment<any>(paymentId);
  }
}
