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
import { Payment } from '../../database/entities/payment.entity';
import { CreateOrderDto } from '../dto/create-payment.dto';
import { PaymentProviderFactory } from '../factories/payment-provider.factory';
import { CreateOrderResult } from '../interfaces/payment-provider.interface';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
    private readonly monitoring: MonitoringService,
    private readonly providerFactory: PaymentProviderFactory,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly notificationQueue: Queue,
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
  ) {}

  async createOrder(createPaymentDto: CreateOrderDto): Promise<CreateOrderResult & { paymentId: string }> {
    const provider = this.providerFactory.get(createPaymentDto.gateway);

    const internalOrderId = `wp_${createPaymentDto.userId}_${Date.now()}`;
    const result = await provider.createOrder({ ...createPaymentDto, internalOrderId });

    const payment = await this.paymentRepository.save(
      this.paymentRepository.create({
        userId: createPaymentDto.userId,
        gateway: createPaymentDto.gateway,
        amount: createPaymentDto.amount,
        currency: result.currency,
        gatewayPaymentId: result.gatewayOrderId,
        internalOrderId,
        status: PaymentStatus.PENDING,
      }),
    );

    this.monitoring.info('Payment order created', {
      context: 'WalletLoadService.createOrder',
      data: {
        paymentId: payment.id,
        userId: createPaymentDto.userId,
        gateway: createPaymentDto.gateway,
        amount: createPaymentDto.amount,
      },
    });

    return { ...result, paymentId: payment.id };
  }

  // Other methods (getPayment, listPayments, processRefund, etc.) would follow a similar pattern
  async handleWebhook(gateway: PaymentGateway, signature: string, rawBody: string, payload: unknown) {
    const provider = this.providerFactory.get(gateway);

    if (!provider.verifyWebhookSignature(signature, rawBody)) {
      this.monitoring.warn('Invalid webhook signature', {
        context: 'PaymentsService.handleWebhook',
        data: { gateway },
      });
      throw new NotValidServerError({
        context: 'PaymentsService.handleWebhook',
        code: ErrorCodes.INTERNAL_SERVER_ERROR,
        public: { message: 'Invalid webhook signature' },
      });
    }

    const result = provider.processWebhook(payload);

    if (result.status !== PaymentStatus.SUCCESS) return;

    const payment = await this.paymentRepository.findOne({
      where: { gatewayPaymentId: result.gatewayOrderId },
    });

    if (!payment) {
      this.monitoring.warn('Webhook for unknown order', {
        context: 'WalletLoadService.handleWebhook',
        data: { gatewayOrderId: result.gatewayOrderId },
      });
      return;
    }

    // 5. Idempotency — already processed
    if (payment.status === PaymentStatus.SUCCESS) {
      this.monitoring.info('Duplicate webhook ignored', {
        context: 'WalletLoadService.handleWebhook',
        data: { paymentId: payment.id },
      });
      return;
    }

    // 6. Credit wallet + mark payment success — single Postgres transaction
    await this.dataSource.transaction(async (em) => {
      await em.update(Payment, payment.id, {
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

    // 7. Notify user — outside transaction, non-critical
    await this.notificationQueue.add('single-notification', {
      type: NotificationJobType.SINGLE,
      payload: {
        userId: payment.userId,
        channel: NotificationChannel.PUSH,
        category: NotificationCategory.WALLET,
        title: 'Wallet Credited',
        content: `Your wallet has been credited with ₹${payment.amount}. Ennjoy `,
      } as NotificationPayload,
    });

    this.monitoring.info('Wallet credited via payment webhook', {
      context: 'WalletLoadService.handleWebhook',
      data: { paymentId: payment.id, userId: payment.userId, amount: payment.amount },
    });
  }
}
