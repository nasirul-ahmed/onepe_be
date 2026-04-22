import { Body, Controller, Headers, Post, RawBody } from '@nestjs/common';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { PaymentsService } from './payments.service';

@Controller('webhook')
export class WebhookController {
  constructor(private readonly paymentService: PaymentsService) {}

  @Post('razorpay')
  async razorpay(
    @Headers('x-razorpay-signature') signature: string,
    @Body() payload: unknown,
    @RawBody() rawBody: string,
  ): Promise<void> {
    await this.paymentService.handleWebhook(PaymentGateway.RAZORPAY, signature, rawBody, payload);
  }

  @Post('cashfree')
  async cashfree(
    @Headers('x-webhook-signature') signature: string,
    @Body() payload: unknown,
    @RawBody() rawBody: string,
  ): Promise<void> {
    await this.paymentService.handleWebhook(PaymentGateway.CASHFREE, signature, rawBody, payload);
  }
}
