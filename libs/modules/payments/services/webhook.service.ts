import { Body, Controller, Headers, Post, RawBodyRequest, Req } from '@nestjs/common';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { PaymentsService } from './payments.service';

@Controller('webhook')
export class WebhookController {
  constructor(private readonly paymentService: PaymentsService) {}

  @Post('razorpay')
  async razorpay(
    @Headers('x-razorpay-signature') signature: string,
    @Body() payload: unknown,
    @Req() req: RawBodyRequest<Request>,
  ): Promise<void> {
    console.log('Raw body length:', req.rawBody?.length);
    console.log('Signature:', signature);
    console.log('Webhook received');

    await this.paymentService.handleWebhook(PaymentGateway.RAZORPAY, signature, req.rawBody, payload);
  }

  @Post('cashfree')
  async cashfree(
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-webhook-timestamp') timestamp: string,
    @Body() payload: unknown,
    @Req() req: RawBodyRequest<Request>,
  ): Promise<void> {
    await this.paymentService.handleWebhook(PaymentGateway.CASHFREE, signature, req.rawBody, payload, timestamp);
  }
}
