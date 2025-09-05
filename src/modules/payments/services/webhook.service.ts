/* eslint-disable @typescript-eslint/no-unused-vars */
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { PaymentGateway } from '@shared/enums/payment.enum';
import * as crypto from 'crypto';
import { MonitoringService } from '../../monitoring';
import { CashfreeProvider } from '../providers/cashfree.provider';
import { RazorpayProvider } from '../providers/razorpay.provider';
import { PaymentsService } from './payments.service';

@Injectable()
export class WebhookService {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly monitoringService: MonitoringService,
    private readonly razorpayProvider: RazorpayProvider,
    private readonly cashfreeProvider: CashfreeProvider,
  ) {}

  async processRazorpayWebhook(signature: string, payload: any, rawBody: string): Promise<any> {
    try {
      // Verify signature first
      const isValid = await this.verifyWebhookSignature(PaymentGateway.RAZORPAY, signature, payload, rawBody);

      if (!isValid) {
        throw new UnauthorizedException(ErrorMessages[ErrorCodes.WEBHOOK_SIGNATURE_INVALID]);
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
        throw new UnauthorizedException(ErrorMessages[ErrorCodes.WEBHOOK_SIGNATURE_INVALID]);
      }

      return await this.paymentsService.processWebhook(PaymentGateway.CASHFREE, {
        payload,
        signature,
        rawBody,
      });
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
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    return expectedSignature === signature;
  }

  private verifyCashfreeSignature(signature: string, rawBody: string): boolean {
    const expectedSignature = crypto
      .createHmac('sha256', process.env.CASHFREE_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('base64');

    return expectedSignature === signature;
  }
}
