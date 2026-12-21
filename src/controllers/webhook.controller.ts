import { PaymentsService } from '@modules/payments/payments.service';
import { MonitoringService } from '@monitoring';
import { Body, Controller, Headers, Post, RawBodyRequest, Req } from '@nestjs/common';
import { PaymentGateway } from '@shared/enums/payment.enum';
import type { FastifyRequest } from 'fastify';

@Controller('webhook')
export class WebhookController {
  constructor(
    private readonly monitoring: MonitoringService,
    private readonly paymentService: PaymentsService,
  ) {}

  @Post('razorpay')
  async razorpay(
    @Headers('x-razorpay-signature') signature: string,
    // Razorpay's per-event id. It is what makes the Postgres dedupe row exact rather than derived.
    @Headers('x-razorpay-event-id') eventId: string,
    @Body() payload: unknown,
    @Req() req: RawBodyRequest<FastifyRequest>,
  ): Promise<void> {
    this.monitoring.debug('Razorpay webhook received', {
      context: 'WebhookController.razorpay',
      data: {
        hasRawBody: !!req.rawBody,
        rawBodyLength: req.rawBody?.length,
        hasSignature: !!signature,
        hasEventId: !!eventId,
      },
    });

    await this.paymentService.handleWebhook(
      PaymentGateway.RAZORPAY,
      signature,
      req.rawBody,
      payload,
      undefined,
      eventId,
    );
  }

  @Post('cashfree')
  async cashfree(
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-webhook-timestamp') timestamp: string,
    @Headers('x-idempotency-key') idempotencyKey: string,
    @Body() payload: unknown,
    @Req() req: RawBodyRequest<FastifyRequest>,
  ): Promise<void> {
    // console.log('cashfree_webhook_recieved', { signature, rawBodyLength: req.rawBody?.length, timestamp });
    this.monitoring.debug('Cashfree webhook received', {
      context: 'WebhookController.cashfree',
      data: {
        hasRawBody: !!req.rawBody,
        rawBodyLength: req.rawBody?.length,
        hasSignature: !!signature,
        hasTimestamp: !!timestamp,
      },
    });
    await this.paymentService.handleWebhook(
      PaymentGateway.CASHFREE,
      signature,
      req.rawBody,
      payload,
      timestamp,
      idempotencyKey,
    );
  }
}
