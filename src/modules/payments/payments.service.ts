import { PaymentWebhookEvent } from '@modules/database/entities/payment-webhook-event.entity';
import { Transaction } from '@modules/database/entities/transaction.entity';
import { CheckoutSession, WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { MonitoringService } from '@modules/monitoring';
import { RedlockClient } from '@modules/redlock/redlock.client';
import { WalletService } from '@modules/wallet/wallet.service';
import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE } from '@shared/constants';
import { ErrorCodes } from '@shared/constants/error-codes';
import { TOPUP_SETTLED_EVENT, TOPUP_SUCCEEDED_EVENT, TopupSettledEvent } from '@shared/constants/events';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { ClientError } from '@shared/errors/client/client.error';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { formatPaise } from '@shared/helpers/money';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { PaymentProviderFactory } from './factories/payment-provider.factory';
import {
  CreateOrderResult,
  CreatePayment,
  GatewayOrderError,
  IPaymentProvider,
  WebhookResult,
} from './interfaces/payment-provider.interface';
import { PaymentGatewaySettingsService } from './payment-gateway-settings.service';

/** What the app needs to open the gateway's checkout. */
export interface CreateOrderResponse extends CheckoutSession {
  topupId: string;
  gateway: PaymentGateway;
  gatewayOrderId: string;
  /** PAISE. */
  amount: number;
  currency: string;
}

/** A top-up request: `clientRequestId` makes a repeated request the same top-up (M11.2). */
export interface TopupRequest extends CreatePayment {
  clientRequestId: string;
}

const UNIQUE_VIOLATION = '23505';

/** GET /wallet/topup/... — what the checkout UI polls. */
export interface TopupStatusView {
  topupId: string;
  status: PaymentStatus;
  /**
   * True once the checkout UI can stop polling (anything but pending). A FAILED top-up can still become SUCCESS if a
   * later attempt on the same gateway order succeeds; the balance then updates on its own.
   */
  isTerminal: boolean;
  /** PAISE. */
  amount: number;
  currency: string;
  gateway: PaymentGateway;
  gatewayOrderId: string;
  createdAt: Date;
  updatedAt: Date;
}

/** creditWallet errors no webhook retry can fix (codes, as the processor's needsReconciliation checks them). */
const WALLET_NOT_CREDITABLE: number[] = [ErrorCodes.WALLET_NOT_FOUND, ErrorCodes.WALLET_NOT_ACTIVE];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Which top-up statuses each webhook outcome may move from (docs/m10-webhook-hardening.md).
 * FAILED → SUCCESS is allowed on purpose: Cashfree and Razorpay let the user retry inside the same order, so a failed
 * attempt can be followed by a successful one, and that payment must be credited.
 */
const SETTLE_FROM = {
  [PaymentStatus.SUCCESS]: [PaymentStatus.PENDING, PaymentStatus.FAILED],
  [PaymentStatus.FAILED]: [PaymentStatus.PENDING],
} as const;

/** The informational transaction row for a failed or refunded attempt. Never the credit's reference (the top-up id). */
const failedAttemptReference = (topupId: string) => `${topupId}:failed`;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly monitoring: MonitoringService,
    private readonly redlock: RedlockClient,
    private readonly providerFactory: PaymentProviderFactory,
    private readonly gatewaySettings: PaymentGatewaySettingsService,
    private readonly eventEmitter: EventEmitter2,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
    @InjectRepository(WalletTopups) private readonly walletTopupRepository: Repository<WalletTopups>,
    @InjectRepository(PaymentWebhookEvent) private readonly webhookEventRepository: Repository<PaymentWebhookEvent>,
  ) {}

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

  /**
   * The PENDING row is written before the gateway order exists. The other way round, a failed insert after a
   * successful create-order left a payable order that no webhook could ever credit. Users only pay after this
   * returns, which is after gatewayOrderId is stored, so a webhook cannot arrive before the row can be matched.
   *
   * The same clientRequestId always means the same top-up and gateway order: a repeat gets the stored checkout back,
   * or finishes a first try whose gateway call got no answer.
   */
  async createOrder(createPaymentDto: TopupRequest): Promise<CreateOrderResponse> {
    const earlier = await this.findByClientRequest(createPaymentDto);
    if (earlier) return this.replayTopup(earlier, createPaymentDto);

    // Switched off in the CMS, or no credentials: refused before any row exists (503, nothing to clean up).
    const provider = this.providerFactory.forNewTopup(createPaymentDto.gateway);

    // The gateway's CMS limits sit inside the app-wide ₹1–₹50,000 checked by the controller.
    const config = this.gatewaySettings.get(createPaymentDto.gateway)?.config;
    if (config) {
      const { minAmountPaise, maxAmountPaise } = config.limits;
      if (createPaymentDto.amount < minAmountPaise || createPaymentDto.amount > maxAmountPaise) {
        throw new NotValidClientError({
          context: 'PaymentsService.createOrder',
          code: ErrorCodes.INVALID_AMOUNT,
          message: `Amount must be between ${formatPaise(minAmountPaise)} and ${formatPaise(maxAmountPaise)}.`,
        });
      }
      createPaymentDto = { ...createPaymentDto, paymentMethods: config.checkout.paymentMethods };
    }

    let payment: WalletTopups;
    try {
      payment = await this.walletTopupRepository.save(
        this.walletTopupRepository.create({
          clientRequestId: createPaymentDto.clientRequestId,
          referenceId: createPaymentDto.referenceId,
          userId: createPaymentDto.userId,
          gateway: createPaymentDto.gateway,
          amount: createPaymentDto.amount, // paise: what we asked the gateway for, and the only amount we credit
          currency: createPaymentDto.currency ?? 'INR',
          status: PaymentStatus.PENDING,
        }),
      );
    } catch (error) {
      // The same request sent twice at once: the other one inserted the row first.
      const winner =
        (error as { code?: string })?.code === UNIQUE_VIOLATION && (await this.findByClientRequest(createPaymentDto));
      if (winner) return this.replayTopup(winner, createPaymentDto);
      throw error;
    }
    return this.openGatewayOrder(provider, payment, createPaymentDto);
  }

  private findByClientRequest({ userId, clientRequestId }: TopupRequest): Promise<WalletTopups | null> {
    return this.walletTopupRepository.findOne({ where: { userId, clientRequestId } });
  }

  private async replayTopup(payment: WalletTopups, request: TopupRequest): Promise<CreateOrderResponse> {
    if (Number(payment.amount) !== request.amount) {
      throw new ClientError({
        context: 'PaymentsService.replayTopup',
        code: ErrorCodes.REQUEST_ID_REUSED,
        httpCode: HttpStatus.CONFLICT,
        message: 'This request was already used for a different amount.',
      });
    }
    if (payment.status !== PaymentStatus.PENDING) {
      throw new ClientError({
        context: 'PaymentsService.replayTopup',
        code: ErrorCodes.PAYMENT_ALREADY_PROCESSED,
        httpCode: HttpStatus.CONFLICT,
        public: { message: 'This top-up has already finished. Start a new one.', topupId: payment.id },
      });
    }
    if (payment.gatewayOrderId) return this.toCheckout(payment);

    // The first try is still running, or its gateway call never got an answer. Same reference, same gateway order.
    return this.openGatewayOrder(this.providerFactory.get(payment.gateway), payment, {
      ...request,
      gateway: payment.gateway,
      referenceId: payment.referenceId,
      paymentMethods: this.gatewaySettings.get(payment.gateway)?.config?.checkout.paymentMethods,
    });
  }

  private toCheckout(payment: WalletTopups): CreateOrderResponse {
    return {
      ...payment.checkoutSession,
      topupId: payment.id,
      gateway: payment.gateway,
      gatewayOrderId: payment.gatewayOrderId,
      amount: Number(payment.amount),
      currency: payment.currency,
    };
  }

  /** Creates the gateway order for a pending top-up and stores it. The first stored order wins. */
  private async openGatewayOrder(
    provider: IPaymentProvider,
    payment: WalletTopups,
    createPaymentDto: CreatePayment,
  ): Promise<CreateOrderResponse> {
    let result: CreateOrderResult;
    try {
      result = await provider.createOrder({ ...createPaymentDto, idempotencyKey: payment.id });
    } catch (error) {
      return this.refuseTopup(payment, error);
    }

    if (Number(result.amount) !== createPaymentDto.amount) {
      this.monitoring.error('Gateway order amount differs from the requested amount', {
        context: 'PaymentsService.createOrder',
        data: { topupId: payment.id, requested: createPaymentDto.amount, gateway: result.amount },
      });
    }

    // Only while no order is stored: of two repeats running at once, both must hand out the order webhooks can find.
    await this.walletTopupRepository.update(
      { id: payment.id, status: PaymentStatus.PENDING, gatewayOrderId: IsNull() },
      {
        gatewayOrderId: result.gatewayOrderId,
        currency: result.currency,
        checkoutSession: { key: result.key, paymentSessionId: result.paymentSessionId },
        gatewayResponse: result.gatewayResponse as WalletTopups['gatewayResponse'], // free-form jsonb
      },
    );
    const stored = await this.walletTopupRepository.findOneByOrFail({ id: payment.id });
    if (!stored.gatewayOrderId) {
      // Closed by the reconcile job while the gateway was answering. The order was never handed out, so nobody can pay it.
      throw this.couldNotStart(HttpStatus.SERVICE_UNAVAILABLE);
    }

    this.monitoring.info('Payment order created', {
      context: 'WalletLoadService.createOrder',
      data: {
        topupId: payment?.id,
        userId: createPaymentDto.userId,
        gateway: createPaymentDto.gateway,
        amount: createPaymentDto.amount,
      },
    });
    return this.toCheckout(stored);
  }

  /**
   * A definite refusal ends the top-up: no gateway order exists, so nothing can be paid. After a timeout or a gateway
   * fault the order may exist, so the top-up stays pending: a repeat can finish it, and the reconcile job closes it.
   */
  private async refuseTopup(payment: WalletTopups, error: unknown): Promise<never> {
    const refused = error instanceof GatewayOrderError && error.refused;
    if (refused) {
      await this.walletTopupRepository.update(
        { id: payment.id, status: PaymentStatus.PENDING, gatewayOrderId: IsNull() },
        {
          status: PaymentStatus.FAILED,
          gatewayResponse: { error: 'Gateway order creation failed' } as WalletTopups['gatewayResponse'],
        },
      );
    }
    this.monitoring.error(`Gateway order not created (${refused ? 'refused' : 'no clear answer'})`, {
      context: 'PaymentsService.refuseTopup',
      data: { topupId: payment.id, gateway: payment.gateway, reason: (error as Error)?.message },
    });
    throw this.couldNotStart(refused ? HttpStatus.BAD_GATEWAY : HttpStatus.SERVICE_UNAVAILABLE);
  }

  private couldNotStart(httpCode: number): ClientError {
    return new ClientError({
      context: 'PaymentsService.createOrder',
      code: ErrorCodes.PAYMENT_CREATION_FAILED,
      httpCode,
      public: { message: 'The payment could not be started. You have not been charged. Try again.' },
    });
  }

  /**
   * M12.1: settles a top-up from what the gateway says when asked, for when its webhook never came. The answer goes
   * through the same lock and the same settling code as a webhook, so whichever comes first credits, and only once.
   * Returns false when the gateway reports no final outcome.
   */
  async reconcileTopup(payment: WalletTopups, giveUp: boolean): Promise<boolean> {
    if (!payment.gatewayOrderId) {
      // No order id was ever stored, so none was handed to the app: nobody can have paid.
      await this.closeUnpaid(payment, 'The payment was never started');
      return true;
    }
    const state = await this.providerFactory.get(payment.gateway).fetchOrderState(payment.gatewayOrderId);
    if (state.refunded) {
      if (await this.closeUnpaid(payment, 'The payment was refunded')) {
        // FAILED, not REFUNDED: the gateway may still be returning the money, but it certainly isn't in the wallet.
        this.emitSettled(payment, PaymentStatus.FAILED);
      }
      await this.flagForReview(payment, 'Paid and then refunded at the gateway; not credited', {
        gateway: payment.gateway,
        gatewayOrderId: payment.gatewayOrderId,
      });
      return true;
    }
    if (state.payment) {
      const { payment: paid } = state;
      await this.settleLocked(paid, () =>
        this.processWebhook(paid, payment.gateway, `reconcile:${paid.gatewayPaymentId}`),
      );
      return true;
    }
    if (giveUp && state.inProgress) throw new Error('A payment is still undecided at the gateway');
    if (!state.closed && !giveUp) return false;
    await this.closeUnpaid(payment, 'No payment was made');
    return true;
  }

  /**
   * PENDING → FAILED; true when this call moved it. A payment that still arrives later is credited all the same
   * (SETTLE_FROM). It tells the user nothing by itself: most of these are checkouts they simply left.
   */
  private async closeUnpaid(payment: WalletTopups, reason: string): Promise<boolean> {
    return this.dataSource.transaction(async (em) => {
      const closed = await em.update(
        WalletTopups,
        {
          id: payment.id,
          status: PaymentStatus.PENDING,
          // The order id we asked about: a repeat of the request may have stored one just now.
          gatewayOrderId: payment.gatewayOrderId ?? IsNull(),
        },
        { status: PaymentStatus.FAILED },
      );
      if (closed.affected) await this.recordFailedAttempt(em, payment, reason, payment.gateway);
      return !!closed.affected;
    });
  }

  /** The reconcile job could not get an answer from the gateway in all its tries: a person has to look. */
  flagUnanswered(payment: WalletTopups): Promise<void> {
    return this.flagForReview(payment, 'The gateway never said whether this was paid; check its dashboard', {
      gateway: payment.gateway,
      gatewayOrderId: payment.gatewayOrderId,
    });
  }

  /** One settlement at a time per gateway order. */
  private async settleLocked({ gatewayOrderId }: WebhookResult, settle: () => Promise<void>): Promise<void> {
    const lock = await this.redlock.lock([`lock:webhook:${gatewayOrderId}`], 10_000);
    try {
      await settle();
    } finally {
      await this.redlock.unlock(lock);
    }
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
      // 401, not 500: nothing is broken on our side, and a retry with the same signature cannot succeed.
      throw new NotAuthenticatedClientError({
        context: 'PaymentsService.handleWebhook',
        code: ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
        message: 'Invalid webhook signature',
      });
    }

    const result = this.parseWebhook(provider, payload, gateway);
    if (!result) {
      this.monitoring.info('Signed webhook event not handled — acknowledged', {
        context: 'PaymentsService.handleWebhook',
        data: { gateway, eventId: idempotencyKey },
      });
      return;
    }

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

    await this.settleLocked(result, async () => {
      await this.processWebhook(result, gateway, eventId);
      await this.webhookEventRepository.update({ id: claim.id }, { processedAt: new Date() });
    });
  }

  /** A signed payload we cannot read is a 422 (the sender's problem), not a 500 from a TypeError deep in an adapter. */
  private parseWebhook(
    provider: { processWebhook(p: unknown): WebhookResult | null },
    payload: unknown,
    gateway: PaymentGateway,
  ): WebhookResult | null {
    try {
      const result = provider.processWebhook(payload);
      if (result === null) return null; // a signed event type we do not act on
      if (!result.gatewayOrderId || !Number.isSafeInteger(result.amount)) throw new Error('missing order id or amount');
      return result;
    } catch (error) {
      if (error instanceof ClientError) throw error;
      this.monitoring.warn('Malformed webhook payload', { context: 'PaymentsService.parseWebhook', data: { gateway } });
      throw new NotValidClientError({
        context: 'PaymentsService.parseWebhook',
        code: ErrorCodes.INVALID_REQUEST,
        message: 'Malformed webhook payload',
      });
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

    switch (result.status) {
      case PaymentStatus.SUCCESS:
        return this.settleSuccess(payment, result, gateway);
      case PaymentStatus.FAILED:
        return this.settleFailed(payment, result, gateway, eventId);
      case PaymentStatus.REFUNDED:
        return this.settleRefund(payment, result, gateway, eventId);
      default:
        // PENDING (Razorpay authorized, Cashfree user-dropped or unknown events): not an outcome, so no change. A later
        // webhook settles it; turning "not yet" into FAILED here is what used to lose late payments.
        this.monitoring.info('Webhook reports no final outcome — no state change', {
          context: 'PaymentsService.processWebhook',
          data: { paymentId: payment.id, gatewayOrderId: result.gatewayOrderId, gateway, status: result.status },
        });
    }
  }

  /**
   * Credits the stored amount once, and only if the gateway reports exactly that amount. The status change is
   * conditional and in the same transaction as the credit (top-up row, then wallet row: the M9 lock order), so
   * concurrent deliveries cannot both credit or leave status and ledger disagreeing.
   */
  private async settleSuccess(payment: WalletTopups, result: WebhookResult, gateway: PaymentGateway): Promise<void> {
    if (!(SETTLE_FROM[PaymentStatus.SUCCESS] as readonly PaymentStatus[]).includes(payment.status)) {
      // The same payment again is a redelivery. A different payment on a settled order is money taken that this
      // top-up will not credit (a second attempt on the order, or a payment after a refund): a person must act.
      if (result.gatewayPaymentId && payment.gatewayPaymentId && result.gatewayPaymentId !== payment.gatewayPaymentId) {
        await this.flagForReview(
          payment,
          `Another payment (${result.gatewayPaymentId}) succeeded on a ${payment.status} top-up — not credited`,
          { gateway, gatewayPaymentId: result.gatewayPaymentId, settledPaymentId: payment.gatewayPaymentId },
        );
        return;
      }
      this.monitoring.info('Success webhook ignored — top-up already settled', {
        context: 'PaymentsService.settleSuccess',
        data: { paymentId: payment.id, status: payment.status },
      });
      return;
    }

    if (Number(result.amount) !== Number(payment.amount)) {
      await this.flagForReview(
        payment,
        `Paid amount ${result.amount} paise differs from the order amount ${payment.amount} paise — not credited`,
        { paid: result.amount, expected: payment.amount, gateway, gatewayPaymentId: result.gatewayPaymentId },
      );
      return;
    }

    let outcome: boolean | { settledPaymentId: string };
    try {
      outcome = await this.creditTopup(payment, result, gateway);
    } catch (error) {
      if (!WALLET_NOT_CREDITABLE.includes((error as { code?: number })?.code as number)) throw error;
      // Rolled back, so the top-up keeps its status. Acknowledge instead of letting the gateway retry until it gives
      // up: no retry can fix a missing or blocked wallet, and the money is captured, so a person must act.
      await this.flagForReview(payment, 'Paid, but the wallet is missing or not active — not credited', {
        gateway,
        gatewayPaymentId: result.gatewayPaymentId,
        code: (error as { code?: number }).code,
      });
      return;
    }

    if (typeof outcome === 'object') {
      // Lost a race to a different payment on the same order (only possible if the Redis lock was lost).
      await this.flagForReview(
        payment,
        `Another payment (${result.gatewayPaymentId}) succeeded on a success top-up — not credited`,
        { gateway, gatewayPaymentId: result.gatewayPaymentId, settledPaymentId: outcome.settledPaymentId },
      );
      return;
    }
    if (!outcome) return;

    this.eventEmitter.emit(TOPUP_SUCCEEDED_EVENT, { topupId: payment.id });
    await this.notify(
      payment,
      PaymentStatus.SUCCESS,
      'Wallet Credited',
      `${formatPaise(payment.amount)} has been added to your wallet.`,
    );

    this.monitoring.info('Wallet credited via webhook', {
      context: 'PaymentsService.settleSuccess',
      data: { paymentId: payment.id, userId: payment.userId, amount: payment.amount, gateway, from: payment.status },
    });
  }

  /**
   * The conditional SUCCESS move and the credit, in one transaction. True when credited; false when this payment was
   * already settled by another delivery; `{ settledPaymentId }` when a different payment settled it first.
   */
  private creditTopup(
    payment: WalletTopups,
    result: WebhookResult,
    gateway: PaymentGateway,
  ): Promise<boolean | { settledPaymentId: string }> {
    return this.dataSource.transaction(async (em) => {
      const moved = await this.moveTopup(em, payment.id, SETTLE_FROM[PaymentStatus.SUCCESS], PaymentStatus.SUCCESS, {
        gatewayPaymentId: result.gatewayPaymentId,
      });
      if (!moved) {
        // Settled since we read it. By this payment (a redelivery): nothing to do. By another payment: flag.
        const now = await em.findOne(WalletTopups, { where: { id: payment.id }, select: ['id', 'gatewayPaymentId'] });
        const settledBy = now?.gatewayPaymentId;
        return settledBy && result.gatewayPaymentId && settledBy !== result.gatewayPaymentId
          ? { settledPaymentId: settledBy }
          : false;
      }

      // Failed-attempt rows written before M10 used the top-up id as their reference, which the credit needs.
      await em.update(
        Transaction,
        { reference: payment.id, status: TransactionStatus.FAILED },
        { reference: failedAttemptReference(payment.id) },
      );

      await this.walletService.creditWallet(
        {
          userId: payment.userId,
          amount: payment.amount,
          description: 'Money added to wallet',
          reference: payment.id,
          idempotencyKey: `load:${payment.id}`,
          metadata: { gateway, provider: gateway },
        },
        em,
      );
      return true;
    });
  }

  /** PENDING → FAILED with one informational FAILED transaction. Nothing is debited: nothing was credited. */
  private async settleFailed(
    payment: WalletTopups,
    result: WebhookResult,
    gateway: PaymentGateway,
    eventId?: string,
  ): Promise<void> {
    const moved = await this.dataSource.transaction(async (em) => {
      const changed = await this.moveTopup(em, payment.id, SETTLE_FROM[PaymentStatus.FAILED], PaymentStatus.FAILED, {
        gatewayPaymentId: result.gatewayPaymentId || null,
      });
      if (changed) await this.recordFailedAttempt(em, payment, 'Adding money failed', gateway, eventId);
      return changed;
    });

    if (!moved) {
      this.monitoring.info('Failed webhook ignored — top-up not pending', {
        context: 'PaymentsService.settleFailed',
        data: { paymentId: payment.id, status: payment.status },
      });
      return;
    }

    await this.notify(
      payment,
      PaymentStatus.FAILED,
      'Payment Failed',
      `Your payment of ${formatPaise(payment.amount)} could not be processed.`,
    );
    this.monitoring.info('Payment marked as failed', {
      context: 'PaymentsService.settleFailed',
      data: { paymentId: payment.id, userId: payment.userId, amount: payment.amount, gateway },
    });
  }

  /**
   * A gateway refund returns money to the payer's source, never to the wallet. Before any credit it just closes the
   * top-up. After a credit the wallet still holds money the gateway has returned: that needs a reversal (M12.6), so
   * the top-up is flagged with an alert and nothing changes automatically.
   */
  private async settleRefund(
    payment: WalletTopups,
    result: WebhookResult,
    gateway: PaymentGateway,
    eventId?: string,
  ): Promise<void> {
    if (payment.status === PaymentStatus.SUCCESS) {
      return this.flagRefundOfSettled(payment, payment.gatewayPaymentId, result, gateway);
    }

    // A partial refund means part of a captured payment stays with us: closing the top-up would hide money that was
    // never credited (e.g. the capture webhook arrives after the refund).
    if (Number(result.amount) < Number(payment.amount)) {
      await this.flagForReview(
        payment,
        `Partial refund of ${result.amount} paise on a top-up that was never credited — not closed`,
        { gateway, gatewayPaymentId: result.gatewayPaymentId, refunded: result.amount, expected: payment.amount },
      );
      return;
    }

    const moved = await this.dataSource.transaction(async (em) => {
      const fromPending = await this.moveTopup(em, payment.id, [PaymentStatus.PENDING], PaymentStatus.REFUNDED, {
        gatewayPaymentId: result.gatewayPaymentId || null,
      });
      if (fromPending) {
        await this.recordFailedAttempt(em, payment, 'Payment refunded', gateway, eventId);
        return true;
      }
      // Already FAILED: its failed-attempt row exists, only the status changes.
      if (await this.moveTopup(em, payment.id, [PaymentStatus.FAILED], PaymentStatus.REFUNDED, {})) return true;
      // Neither moved: settled since we read it. If a success credited it meanwhile, the refund still needs a person.
      const now = await em.findOne(WalletTopups, {
        where: { id: payment.id },
        select: ['id', 'status', 'gatewayPaymentId'],
      });
      return now?.status === PaymentStatus.SUCCESS ? { creditedPaymentId: now.gatewayPaymentId } : false;
    });

    if (typeof moved === 'object') {
      return this.flagRefundOfSettled(payment, moved.creditedPaymentId, result, gateway);
    }
    if (!moved) return;

    await this.notify(
      payment,
      PaymentStatus.REFUNDED,
      'Payment Refunded',
      `${formatPaise(payment.amount)} has been refunded to your original payment method.`,
    );
  }

  /**
   * A refund on a credited top-up. Only a refund of the credited payment means the wallet holds money the gateway
   * returned; a refund of another payment (the uncredited second one) must not lead anyone to reverse the credit.
   */
  private async flagRefundOfSettled(
    payment: WalletTopups,
    creditedPaymentId: string | null | undefined,
    result: WebhookResult,
    gateway: PaymentGateway,
  ): Promise<void> {
    const otherPayment =
      !!result.gatewayPaymentId && !!creditedPaymentId && result.gatewayPaymentId !== creditedPaymentId;
    const reason = otherPayment
      ? `Refund of uncredited payment ${result.gatewayPaymentId} — no wallet action`
      : 'Refunded at the gateway after the wallet was credited — reverse manually';
    await this.flagForReview(payment, reason, {
      gateway,
      gatewayPaymentId: result.gatewayPaymentId,
      creditedPaymentId,
    });
  }

  /** Conditional status change: true only if the top-up was still in one of `from`. Locks the top-up row. */
  private async moveTopup(
    em: EntityManager,
    id: string,
    from: readonly PaymentStatus[],
    to: PaymentStatus,
    changes: Partial<WalletTopups>,
  ): Promise<boolean> {
    const updated = await em
      .createQueryBuilder()
      .update(WalletTopups)
      .set({ ...changes, status: to })
      .where('id = :id AND status IN (:...from)', { id, from })
      .execute();
    return updated.affected === 1;
  }

  private async recordFailedAttempt(
    em: EntityManager,
    payment: WalletTopups,
    description: string,
    gateway: PaymentGateway,
    eventId?: string,
  ): Promise<void> {
    const wallet = await em.findOne(Wallet, { where: { userId: payment.userId }, select: ['id'] });
    if (!wallet) {
      this.monitoring.warn('Wallet not found for failed payment transaction', {
        context: 'PaymentsService.recordFailedAttempt',
        data: { userId: payment.userId, paymentId: payment.id },
      });
      return;
    }
    await em.save(
      em.create(Transaction, {
        userId: payment.userId,
        walletId: wallet.id,
        amount: payment.amount,
        type: TransactionType.CREDIT,
        status: TransactionStatus.FAILED,
        description,
        reference: failedAttemptReference(payment.id),
        provider: gateway,
        idempotencyKey: eventId,
        completedAt: new Date(),
      }),
    );
  }

  /** No state change; records why and raises an error-level alert for a person. */
  private async flagForReview(payment: WalletTopups, reason: string, data: Record<string, unknown>): Promise<void> {
    // Appended, never overwritten: an earlier reason may still need action. A reason already recorded is not added
    // again (redeliveries, repeated refund events), so repeats cannot push a new one past the 255 cap.
    await this.walletTopupRepository
      .createQueryBuilder()
      .update(WalletTopups)
      .set({ reviewReason: () => `left(concat_ws(' | ', "reviewReason", :reason::text), 255)` })
      .where('id = :id', { id: payment.id })
      .andWhere(`position(:reason::text in coalesce("reviewReason", '')) = 0`)
      .setParameters({ reason })
      .execute();
    this.monitoring.error(`Top-up ${payment.id} needs review: ${reason}`, {
      context: 'PaymentsService.flagForReview',
      data: { paymentId: payment.id, userId: payment.userId, ...data },
    });
  }

  /** Puts the result on the user's notifications page. Only after the commit. */
  private emitSettled({ id }: WalletTopups, status: TopupSettledEvent['status']): void {
    this.eventEmitter.emit(TOPUP_SETTLED_EVENT, { topupId: id, status } satisfies TopupSettledEvent);
  }

  /** Tells the user on the notifications page and by push. */
  private async notify(
    payment: WalletTopups,
    status: TopupSettledEvent['status'],
    title: string,
    content: string,
  ): Promise<void> {
    this.emitSettled(payment, status);
    const payload: NotificationPayload = {
      userId: payment.userId,
      channel: NotificationChannel.PUSH,
      category: NotificationCategory.WALLET,
      title,
      content,
    } as NotificationPayload;
    await this.notificationQueue.add('single-notification', { type: NotificationJobType.SINGLE, payload });
  }
}
