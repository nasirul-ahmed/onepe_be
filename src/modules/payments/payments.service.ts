import { PaymentWebhookEvent } from '@modules/database/entities/payment-webhook-event.entity';
import { Transaction } from '@modules/database/entities/transaction.entity';
import { User } from '@modules/database/entities/user.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { MonitoringService } from '@modules/monitoring';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { WalletService } from '@modules/wallet/wallet.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE } from '@shared/constants';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { formatPaise } from '@shared/helpers/money';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import { CreateOrderResult, CreatePayment, WebhookResult } from './interfaces/payment-provider.interface';

export interface CreateOrderResponse extends CreateOrderResult {
  topupId?: string;
  gateway?: PaymentGateway;
  paymentSessionId?: string;
}

/** GET /wallet/topup/... — what the checkout UI polls. */
export interface TopupStatusView {
  topupId: string;
  status: PaymentStatus;
  /** True once the status can no longer change through a normal webhook (anything but pending). */
  isTerminal: boolean;
  /** PAISE. */
  amount: number;
  currency: string;
  gateway: PaymentGateway;
  gatewayOrderId: string;
  createdAt: Date;
  updatedAt: Date;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly monitoring: MonitoringService,
    private readonly redlock: RedlockClient,
    private readonly providerFactory: PaymentProviderFactory,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
    @InjectRepository(WalletTopups) private readonly walletTopupRepository: Repository<WalletTopups>,
    @InjectRepository(PaymentWebhookEvent) private readonly webhookEventRepository: Repository<PaymentWebhookEvent>,
  ) {}

  private isTerminalStatus(status: PaymentStatus): boolean {
    return status === PaymentStatus.SUCCESS || status === PaymentStatus.FAILED || status === PaymentStatus.REFUNDED;
  }

  /** Gateway for new top-ups (PAYMENTS_DEFAULT_GATEWAY). */
  defaultGateway(): PaymentGateway {
    return this.providerFactory.defaultGateway();
  }

  /** Owner-scoped lookup of a top-up by its gateway order id; null when missing or not the caller's. */
  findTopupForUser(gatewayOrderId: string, userId: string): Promise<WalletTopups | null> {
    return this.walletTopupRepository.findOne({ where: { gatewayOrderId, userId } });
  }

  /**
   * Owner-scoped top-up status for the checkout UI to poll. Read-only: the status only ever changes through a
   * signed webhook. Looks up by top-up id or by gateway order id (Cashfree's return_url only carries the latter).
   */
  async getTopupStatus(userId: string, by: { topupId: string } | { gatewayOrderId: string }): Promise<TopupStatusView> {
    const where =
      'topupId' in by
        ? UUID_PATTERN.test(by.topupId) // a non-uuid would make Postgres throw on the uuid column
          ? { id: by.topupId, userId }
          : undefined
        : { gatewayOrderId: by.gatewayOrderId, userId };

    const topup = where ? await this.walletTopupRepository.findOne({ where }) : null;

    // Missing and someone else's look the same.
    if (!topup) {
      throw new NotFoundClientError({
        context: 'PaymentsService.getTopupStatus',
        code: ErrorCodes.PAYMENT_NOT_FOUND,
        message: 'Top-up not found',
      });
    }

    return {
      topupId: topup.id,
      status: topup.status,
      isTerminal: topup.status !== PaymentStatus.PENDING,
      amount: Number(topup.amount), // paise
      currency: topup.currency,
      gateway: topup.gateway,
      gatewayOrderId: topup.gatewayOrderId,
      createdAt: topup.createdAt,
      updatedAt: topup.updatedAt,
    };
  }

  async createOrder(createPaymentDto: CreatePayment): Promise<CreateOrderResponse> {
    const provider = this.providerFactory.get(createPaymentDto.gateway);

    const result = await provider.createOrder(createPaymentDto);

    // Paise. Every adapter returns the amount it was given (CreatePayment.amount, paise).
    const newAmount = Number(result.amount);

    const payment = await this.walletTopupRepository.save(
      this.walletTopupRepository.create({
        referenceId: createPaymentDto.referenceId,
        userId: createPaymentDto.userId,
        gateway: createPaymentDto.gateway,
        amount: newAmount,
        currency: result.currency,
        gatewayOrderId: result.gatewayOrderId,
        status: PaymentStatus.PENDING,
        gatewayResponse: result.gatewayResponse,
      }),
    );

    this.monitoring.info('Payment order created', {
      context: 'WalletLoadService.createOrder',
      data: {
        topupId: payment?.id,
        userId: createPaymentDto.userId,
        gateway: createPaymentDto.gateway,
        amount: createPaymentDto.amount,
        paymentSessionId: result?.paymentSessionId,
      },
    });

    delete result.gatewayResponse;

    const returnData: CreateOrderResponse = {
      ...result,
      amount: newAmount,
      topupId: payment.id,
      gateway: createPaymentDto.gateway,
      paymentSessionId: result.paymentSessionId,
    };

    return returnData;
  }

  // Other methods (getPayment, listPayments, processRefund, etc.) would follow a similar pattern
  async handleWebhook(
    gateway: PaymentGateway,
    signature: string,
    rawBody: Buffer<ArrayBufferLike>,
    payload: unknown,
    timestamp?: string,
    idempotencyKey?: string,
  ): Promise<void> {
    const provider = this.providerFactory.get(gateway);

    if (!provider.verifyWebhookSignature(signature, rawBody, timestamp, idempotencyKey)) {
      this.monitoring.warn('Invalid webhook signature', {
        context: 'PaymentsService.handleWebhook',
        data: { gateway },
      });
      throw new NotValidServerError({
        context: 'PaymentsService.handleWebhook',
        code: ErrorCodes.INTERNAL_SERVER_ERROR,
        message: 'Invalid webhook signature',
      });
    }

    const result = provider.processWebhook(payload);

    // Postgres is the dedupe authority for every gateway. The Redis key this replaced only covered
    // Cashfree (it needed the provider to send an idempotency header) and could not survive a flush.
    const eventId = idempotencyKey?.trim() || this.deriveEventId(result);

    const claim = await this.claimWebhookEvent(gateway, eventId, result);

    if (!claim.claimed) {
      this.monitoring.info('Duplicate webhook ignored — event already processed', {
        context: 'PaymentsService.handleWebhook',
        data: { gateway, eventId, gatewayOrderId: result.gatewayOrderId },
      });
      return;
    }

    // acquire lock
    const lockKey = `lock:webhook:${result.gatewayOrderId}`;
    const lock = await this.redlock.lock([lockKey], 10_000);

    try {
      await this.processWebhook(result, gateway, eventId);

      await this.webhookEventRepository.update({ id: claim.id }, { processedAt: new Date() });
    } finally {
      await this.redlock.unlock(lock);
    }
  }

  /**
   * Fallback event id for gateways that do not send one. Deterministic, so a redelivery of the same
   * event collides on the unique index instead of producing a second credit.
   */
  private deriveEventId(result: WebhookResult): string {
    return [result.gatewayOrderId, result.gatewayPaymentId, result.status].filter(Boolean).join(':');
  }

  /**
   * Inserts the event row and reports whether this caller owns the processing.
   *
   * `ON CONFLICT DO NOTHING` makes the claim atomic across instances. A conflicting row that was never
   * stamped `processedAt` means an earlier attempt died mid-flight, so the retry is allowed through —
   * the downstream work is idempotent (terminal-status check plus the `load:{topupId}` wallet key),
   * whereas treating "row exists" as "already credited" would lose the credit permanently.
   */
  private async claimWebhookEvent(
    gateway: PaymentGateway,
    eventId: string,
    result: WebhookResult,
  ): Promise<{ claimed: boolean; id?: string }> {
    const inserted = await this.webhookEventRepository
      .createQueryBuilder()
      .insert()
      .into(PaymentWebhookEvent)
      .values({
        gateway,
        eventId,
        gatewayOrderId: result.gatewayOrderId,
        gatewayPaymentId: result.gatewayPaymentId,
        status: result.status,
      })
      .orIgnore()
      .returning(['id'])
      .execute();

    const insertedId: string | undefined = inserted.raw?.[0]?.id;

    if (insertedId) {
      return { claimed: true, id: insertedId };
    }

    const existing = await this.webhookEventRepository.findOne({
      where: { gateway, eventId },
      select: { id: true, processedAt: true },
    });

    if (existing && !existing.processedAt) {
      this.monitoring.warn('Replaying webhook event that was never marked processed', {
        context: 'PaymentsService.claimWebhookEvent',
        data: { gateway, eventId },
      });

      return { claimed: true, id: existing.id };
    }

    return { claimed: false };
  }

  private async processWebhook(result: WebhookResult, gateway: PaymentGateway, eventId?: string) {
    const payment = await this.walletTopupRepository.findOne({
      where: { gatewayOrderId: result.gatewayOrderId },
    });

    if (!payment) {
      this.monitoring.warn('Webhook for unknown order', {
        context: 'PaymentsService.processWebhookWithLock',
        data: { gatewayOrderId: result.gatewayOrderId },
      });
      return;
    }

    // A webhook may only settle an order its own gateway created. Without this, a validly signed demo webhook
    // (its secret is a local dev value) could name a Cashfree order id and credit it.
    if (payment.gateway !== gateway) {
      this.monitoring.warn('Webhook gateway does not match the order gateway — ignored', {
        context: 'PaymentsService.processWebhook',
        data: { paymentId: payment.id, orderGateway: payment.gateway, webhookGateway: gateway },
      });
      return;
    }

    if (this.isTerminalStatus(payment.status)) {
      this.monitoring.info('Webhook ignored — payment already in terminal state', {
        context: 'PaymentsService.processWebhookWithLock',
        data: { paymentId: payment.id, status: payment.status },
      });
      return;
    }

    // Not an outcome: the payment is still in flight. Leave the top-up PENDING for a later webhook to settle,
    // rather than letting the branch below turn "not yet" into a terminal FAILED.
    if (result.status === PaymentStatus.PENDING) {
      this.monitoring.info('Webhook reports payment still pending — no state change', {
        context: 'PaymentsService.processWebhook',
        data: { paymentId: payment.id, gatewayOrderId: result.gatewayOrderId, gateway },
      });
      return;
    }

    if (result.status !== PaymentStatus.SUCCESS) {
      const isRefunded = result.status === PaymentStatus.REFUNDED;

      await this.dataSource.transaction(async (em) => {
        await em.update(WalletTopups, payment.id, {
          status: isRefunded ? PaymentStatus.REFUNDED : PaymentStatus.FAILED,
          gatewayPaymentId: result.gatewayPaymentId || null,
        });

        const wallet = await em.findOne(Wallet, {
          where: { user: { id: payment.userId } },
          select: ['id'],
        });

        if (!wallet) {
          this.monitoring.warn('Wallet not found for failed payment transaction', {
            context: 'PaymentsService.processWebhook',
            data: { userId: payment.userId, paymentId: payment.id },
          });
          return;
        }

        const transaction = em.create(Transaction, {
          user: { id: payment.userId } as User,
          wallet: { id: wallet.id } as Wallet,
          amount: payment.amount,
          type: TransactionType.CREDIT,
          status: TransactionStatus.FAILED,
          description: isRefunded ? `Payment refunded via ${gateway}` : `Payment failed via ${gateway}`,
          reference: payment.id,
          provider: gateway,
          idempotencyKey: eventId,
          completedAt: new Date(),
        });

        await em.save(Transaction, transaction);
      });

      // await this.walletTopupRepository.update(payment.id, {
      //   status: isRefunded ? PaymentStatus.REFUNDED : PaymentStatus.FAILED,
      //   gatewayPaymentId: result.gatewayPaymentId || null,
      // });

      this.monitoring.info('Payment marked as failed', {
        context: 'PaymentsService.handleFailedPayment',
        data: {
          paymentId: payment.id,
          userId: payment.userId,
          amount: payment.amount,
          status: isRefunded ? PaymentStatus.REFUNDED : PaymentStatus.FAILED,
          gateway,
        },
      });

      await this.notificationQueue.add('single-notification', {
        type: NotificationJobType.SINGLE,
        payload: {
          userId: payment.userId,
          channel: NotificationChannel.PUSH,
          category: NotificationCategory.WALLET,
          title: isRefunded ? 'Payment Refunded' : 'Payment Failed',
          content: isRefunded
            ? `${formatPaise(payment.amount)} has been refunded to your wallet.`
            : `Your payment of ${formatPaise(payment.amount)} could not be processed.`,
        } as NotificationPayload,
      });
      return;
    }

    // used same Entity Manager for all the operations to ensure atomicity
    await this.dataSource.transaction(async (em) => {
      await em.update(WalletTopups, payment.id, {
        status: PaymentStatus.SUCCESS,
        gatewayPaymentId: result.gatewayPaymentId,
      });

      await this.walletService.creditWallet(
        {
          userId: payment.userId,
          amount: payment.amount,
          description: `Wallet load via ${gateway}`,
          reference: payment.id,
          idempotencyKey: `load:${payment.id}`,
          metadata: { gateway, provider: gateway },
        },
        em,
      );
    });

    await this.notificationQueue.add('single-notification', {
      type: NotificationJobType.SINGLE,
      payload: {
        userId: payment.userId,
        channel: NotificationChannel.PUSH,
        category: NotificationCategory.WALLET,
        title: 'Wallet Credited',
        content: `${formatPaise(payment.amount)} has been added to your wallet.`,
      } as NotificationPayload,
    });

    this.monitoring.info('Wallet credited via webhook', {
      context: 'PaymentsService.processWebhookWithLock',
      data: { paymentId: payment.id, userId: payment.userId, amount: payment.amount, gateway },
    });
  }
}
