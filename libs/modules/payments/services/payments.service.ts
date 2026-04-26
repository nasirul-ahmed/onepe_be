import { CacheService } from '@modules/cache/cache.service';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { MonitoringService } from '@modules/monitoring';
import { WalletService } from '@modules/wallet/wallet.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { NOTIFICATION_QUEUE } from '@shared/constants';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotificationJobType } from '@shared/enums/notification-queue.enum';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { NotificationPayload } from '@shared/interfaces/NotificationPayload';
import { Queue } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { PaymentProviderFactory } from '../factories/payment-provider.factory';
import { CreateOrderResult, CreatePayment } from '../interfaces/payment-provider.interface';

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
    private readonly providerFactory: PaymentProviderFactory,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
    @InjectRepository(WalletTopups) private readonly walletTopupRespository: Repository<WalletTopups>,
  ) {
    // console.log(this.dataSource.entityMetadatas.map((e) => e.name));
  }

  async createOrder(createPaymentDto: CreatePayment): Promise<CreateOrderResponse> {
    const provider = this.providerFactory.get(createPaymentDto.gateway);

    const result = await provider.createOrder(createPaymentDto);

    const newAmount = typeof result.amount === 'string' ? parseInt(result.amount, 10) : result.amount;

    const payment = await this.walletTopupRespository.save(
      this.walletTopupRespository.create({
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
      // context: 'WalletLoadService.createOrder',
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
        // context: 'PaymentsService.handleWebhook',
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
          // context: 'PaymentsService.handleWebhook',
          data: { gateway, idempotencyKey },
        });
        return; // return 200 — Cashfree won't retry again
      }
    }

    const result = provider.processWebhook(payload);

    console.log('webhook result', result);

    if (result.status !== PaymentStatus.SUCCESS) return;

    const payment = await this.walletTopupRespository.findOne({
      where: { gatewayOrderId: result.gatewayOrderId },
    });

    console.log('repository wallet_topups', payment);

    if (!payment) {
      this.monitoring.warn('Webhook for unknown order', {
        // context: 'WalletLoadService.handleWebhook',
        data: { gatewayOrderId: result.gatewayOrderId },
      });
      return;
    }

    // 5. Idempotency — already processed
    if (payment.status === PaymentStatus.SUCCESS) {
      this.monitoring.info('Duplicate webhook ignored', {
        // context: 'WalletLoadService.handleWebhook',
        data: { paymentId: payment.id },
      });
      return;
    }

    // 6. Credit wallet + mark payment success — single Postgres transaction

    console.log('Crediting wallet + marking payment success — starting single Postgres transaction');

    await this.dataSource.transaction(async (em) => {
      await em.update(WalletTopups, payment.id, {
        status: PaymentStatus.SUCCESS,
        gatewayPaymentId: result.gatewayPaymentId,
      });

      await this.walletService.creditWallet({
        userId: payment.userId,
        amount: payment.amount,
        description: payment.description || `Wallet load via ${gateway}`,
        reference: payment.id,
        idempotencyKey: `load:${payment.id}`,
      });
    });

    if (idempotencyKey) {
      const redisKey = `webhook:processed:${gateway}:${idempotencyKey}`;
      await this.cacheService.setCache({ key: redisKey, data: '1', expire: 72 * 60 * 60 });
    }

    // 7. Notify user — outside transaction, non-critical

    console.log("completed transation commit!!! sending notification to user")
    await this.notificationQueue.add('single-notification', {
      type: NotificationJobType.SINGLE,
      payload: {
        userId: payment.userId,
        channel: NotificationChannel.PUSH,
        category: NotificationCategory.WALLET,
        title: 'Wallet Credited',
        content: `Your wallet has been credited with ₹${payment.amount}.`,
      } as NotificationPayload,
    });

    this.monitoring.info('Wallet credited via payment webhook', {
      // context: 'WalletLoadService.handleWebhook',
      data: { paymentId: payment.id, userId: payment.userId, amount: payment.amount },
    });
  }
}
