import { MonitoringService } from '@modules/monitoring';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { randomUUID } from 'crypto';
import type { FastifyInstance } from 'fastify';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { PaymentsService } from './payments.service';
import {
  DEMO_WEBHOOK_HEADERS,
  DemoPaymentOutcome,
  DemoPaymentProvider,
  DemoWebhookPayload,
} from './providers/demo.provider';

export interface CompleteDemoPaymentInput {
  outcome: DemoPaymentOutcome;
  delayMs?: number;
  duplicate?: boolean;
  tamperSignature?: boolean;
}

export interface CompleteDemoPaymentResult {
  topupId: string;
  gatewayOrderId: string;
  eventId: string;
  outcome: DemoPaymentOutcome;
  /** Set when delivery was deferred by delayMs. */
  scheduledInMs?: number;
  /** HTTP status the real webhook route answered, per delivery (two when duplicate). */
  deliveries?: number[];
  /** wallet_topups.status after delivery (not set when scheduled). */
  topupStatus?: PaymentStatus;
}

/**
 * Plays the gateway's part for demo top-ups: builds the webhook a real gateway would send, signs it and delivers
 * it to POST /webhook/demo through Fastify's inject — the real route, raw-body capture, signature check and
 * PaymentsService.handleWebhook. Nothing here touches a balance.
 */
@Injectable()
export class DemoPaymentsService implements OnModuleDestroy {
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly factory: PaymentProviderFactory,
    private readonly payments: PaymentsService,
    private readonly demoProvider: DemoPaymentProvider,
    private readonly adapterHost: HttpAdapterHost,
    private readonly monitoring: MonitoringService,
  ) {}

  isEnabled(): boolean {
    return this.factory.isAvailable(PaymentGateway.DEMO);
  }

  async complete(
    userId: string,
    gatewayOrderId: string,
    input: CompleteDemoPaymentInput,
  ): Promise<CompleteDemoPaymentResult> {
    const topup = this.isEnabled() ? await this.payments.findTopupForUser(gatewayOrderId, userId) : null;

    // One answer for "demo disabled", "no such order", "not yours" and "not a demo order": nothing to leak.
    if (!topup || topup.gateway !== PaymentGateway.DEMO) {
      throw new NotFoundClientError({
        context: 'DemoPaymentsService.complete',
        code: ErrorCodes.PAYMENT_NOT_FOUND,
        message: 'Demo payment not found',
      });
    }

    const eventId = randomUUID();
    const payload: DemoWebhookPayload = {
      event: `payment.${input.outcome}`,
      data: {
        orderId: topup.gatewayOrderId,
        paymentId: `demo_pay_${topup.id}`,
        amount: Number(topup.amount), // paise, as stored
        status: input.outcome,
      },
    };
    const deliverAll = async (): Promise<number[]> => {
      const codes = [await this.deliver(payload, eventId, !!input.tamperSignature)];
      if (input.duplicate) codes.push(await this.deliver(payload, eventId, !!input.tamperSignature));
      return codes;
    };

    const base = { topupId: topup.id, gatewayOrderId: topup.gatewayOrderId, eventId, outcome: input.outcome };

    if (input.delayMs) {
      // In-process timer: lost if the server restarts, which is acceptable for a demo (documented).
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        deliverAll().catch((error) =>
          this.monitoring.error('Delayed demo webhook delivery failed', {
            context: 'DemoPaymentsService.complete',
            error,
            data: { topupId: topup.id, eventId },
          }),
        );
      }, input.delayMs);
      this.timers.add(timer);
      return { ...base, scheduledInMs: input.delayMs };
    }

    const deliveries = await deliverAll();
    const after = await this.payments.findTopupForUser(gatewayOrderId, userId);
    return { ...base, deliveries, topupStatus: after?.status };
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private async deliver(payload: DemoWebhookPayload, eventId: string, tamper: boolean): Promise<number> {
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    let signature = this.demoProvider.sign(body, timestamp, eventId);
    if (tamper) signature = (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1);

    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();
    const response = await fastify.inject({
      method: 'POST',
      url: '/webhook/demo',
      headers: {
        'content-type': 'application/json',
        [DEMO_WEBHOOK_HEADERS.signature]: signature,
        [DEMO_WEBHOOK_HEADERS.timestamp]: timestamp,
        [DEMO_WEBHOOK_HEADERS.eventId]: eventId,
      },
      payload: body,
    });

    this.monitoring.info('Demo webhook delivered', {
      context: 'DemoPaymentsService.deliver',
      data: {
        gatewayOrderId: payload.data.orderId,
        outcome: payload.data.status,
        eventId,
        statusCode: response.statusCode,
      },
    });
    return response.statusCode;
  }
}
