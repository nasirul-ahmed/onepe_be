/* eslint-disable @typescript-eslint/no-unused-vars */
import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import * as crypto from 'crypto';
import { PaymentsConfigService } from 'src/configuration/payments';
import { MonitoringService } from '../../monitoring';
import { PaymentsService } from './payments.service';

@Injectable()
export class WebhookService {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly monitoringService: MonitoringService,
    private readonly configService: PaymentsConfigService,
  ) {}

  async processRazorpayWebhook(signature: string, payload: any, rawBody: string): Promise<any> {
    try {
      // Verify signature first
      const isValid = await this.verifyWebhookSignature(PaymentGateway.RAZORPAY, signature, payload, rawBody);

      if (!isValid) {
        throw new NotValidServerError({
          context: this,
          code: ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
        });
      }

      return await this.paymentsService.processWebhook(PaymentGateway.RAZORPAY, {
        payload,
        signature,
        rawBody,
      });
    } catch (error) {
      this.monitoringService.error('Failed to process Razorpay webhook', {
        context: 'WebhookService',
        error: error.message,
        data: { signature: signature.substring(0, 20) + '...' },
      });
      throw error;
    }
  }

  async processCashfreeWebhook(signature: string, payload: any, rawBody: string): Promise<any> {
    try {
      // Verify signature first
      const isValid = await this.verifyWebhookSignature(PaymentGateway.CASHFREE, signature, payload, rawBody);

      if (!isValid) {
        throw new NotValidServerError({
          context: this,
          code: ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
        });
      }

      const webhookResponse = await this.paymentsService.processWebhook(PaymentGateway.CASHFREE, {
        payload,
        signature,
        rawBody,
      });

      return webhookResponse;
    } catch (error) {
      this.monitoringService.error('Failed to process Cashfree webhook', {
        context: 'WebhookService',
        error: error.message,
        data: { signature: signature.substring(0, 20) + '...' },
      });
      throw error;
    }
  }

  async verifyWebhookSignature(
    gateway: PaymentGateway,
    signature: string,
    payload: any,
    rawBody: string,
  ): Promise<boolean> {
    try {
      switch (gateway) {
        case PaymentGateway.RAZORPAY:
          return this.verifyRazorpaySignature(signature, rawBody);
        case PaymentGateway.CASHFREE:
          return this.verifyCashfreeSignature(signature, rawBody);
        default:
          this.monitoringService.warn('Unknown gateway for signature verification', {
            context: 'WebhookService',
            data: { gateway },
          });
          return false;
      }
    } catch (error) {
      this.monitoringService.error('Failed to verify webhook signature', {
        context: 'WebhookService',
        error: error.message,
        data: { gateway },
      });
      return false;
    }
  }

  private verifyRazorpaySignature(signature: string, rawBody: string): boolean {
    const expectedSignature = crypto
      .createHmac('sha256', this.configService.razorpay.webhookSecret)
      .update(rawBody)
      .digest('hex');

    return expectedSignature === signature;
  }

  private verifyCashfreeSignature(signature: string, rawBody: string): boolean {
    const expectedSignature = crypto
      .createHmac('sha256', this.configService.cashfree.webhookSecret)
      .update(rawBody)
      .digest('base64');

    return expectedSignature === signature;
  }
}
