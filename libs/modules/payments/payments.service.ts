import { CacheService } from '@modules/cache/cache.service';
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
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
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
@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly monitoring: MonitoringService,
    private readonly cacheService: CacheService,
    private readonly redlock: RedlockClient,
    private readonly providerFactory: PaymentProviderFactory,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
    @InjectRepository(WalletTopups) private readonly walletTopupRepository: Repository<WalletTopups>,
  ) {
    // console.log(this.dataSource.entityMetadatas.map((e) => e.name));
  }

  private isTerminalStatus(status: PaymentStatus): boolean {
    return status === PaymentStatus.SUCCESS || status === PaymentStatus.FAILED || status === PaymentStatus.REFUNDED;
  }

  async createOrder(createPaymentDto: CreatePayment): Promise<CreateOrderResponse> {
    console.log(createPaymentDto);
    const provider = this.providerFactory.get(createPaymentDto.gateway);

    const result = await provider.createOrder(createPaymentDto);

    const newAmount = typeof result.amount === 'string' ? parseInt(result.amount, 10) : result.amount;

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

    if (!provider.verifyWebhookSignature(signature, rawBody, timestamp)) {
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

    // Redis level idempotency only (it now work only for cashfree, TODO: later we check for razorpay too)
    if (idempotencyKey) {
      const redisKey = `webhook:processed:${gateway}:${idempotencyKey}`;
      const alreadyProcessed = await this.cacheService.getCache(redisKey);

      if (alreadyProcessed) {
        this.monitoring.info('Duplicate webhook ignored via idempotency key', {
          context: 'PaymentsService.handleWebhook',
          data: { gateway, idempotencyKey },
        });
        return;
      }
    }

    const result = provider.processWebhook(payload);

    // acquire lock
    const lockKey = `lock:webhook:${result.gatewayOrderId}`;
    const lock = await this.redlock.lock([lockKey], 10_000);

    try {
      await this.processWebhook(result, gateway, idempotencyKey);
    } finally {
      await this.redlock.unlock(lock);
    }
  }

  private async processWebhook(result: WebhookResult, gateway: PaymentGateway, idempotencyKey?: string) {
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

    if (this.isTerminalStatus(payment.status)) {
      this.monitoring.info('Webhook ignored — payment already in terminal state', {
        context: 'PaymentsService.processWebhookWithLock',
        data: { paymentId: payment.id, status: payment.status },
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
          idempotencyKey: idempotencyKey,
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
            ? `₹${payment.amount} has been refunded to your wallet.`
            : `Your payment of ₹${payment.amount} could not be processed.`,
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

    if (idempotencyKey) {
      const redisKey = `webhook:processed:${gateway}:${idempotencyKey}`;
      await this.cacheService.setCache({ key: redisKey, data: '1', expire: 72 * 60 * 60 });
    }

    await this.notificationQueue.add('single-notification', {
      type: NotificationJobType.SINGLE,
      payload: {
        userId: payment.userId,
        channel: NotificationChannel.PUSH,
        category: NotificationCategory.WALLET,
        title: 'Wallet Credited',
        content: `₹${payment.amount} has been added to your wallet.`,
      } as NotificationPayload,
    });

    this.monitoring.info('Wallet credited via webhook', {
      context: 'PaymentsService.processWebhookWithLock',
      data: { paymentId: payment.id, userId: payment.userId, amount: payment.amount, gateway },
    });
  }
}
