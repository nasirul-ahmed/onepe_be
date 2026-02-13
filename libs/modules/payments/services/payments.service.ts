import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { NotValidServerError } from '@shared/errors/server/not-valid.error';
import { CacheService } from 'src/modules/cache/cache.service';
import { MonitoringService } from 'src/modules/monitoring';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { PaymentQueryDto } from '../dto/payment-query.dto';
import { RefundDto } from '../dto/refund.dto';
import { Payment } from '../../database/entities/payment.entity';
import { PaymentProviderFactory } from '../factories/payment-provider.factory';
import { DemoPaymentProvider } from '../providers/demo.provider';
import { PaymentOperationsStrategy } from '../strategies/payment-operations.strategy';

@Injectable()
export class PaymentsService {
  private readonly MAX_RETRIES = 3;
  private readonly RETRY_DELAY = 30 * 60 * 1000; // 30 minutes

  constructor(
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
    private readonly cacheService: CacheService,
    private readonly monitoringService: MonitoringService,
    private readonly providerFactory: PaymentProviderFactory,
    private readonly operationsStrategy: PaymentOperationsStrategy,
    private readonly demoProvider: DemoPaymentProvider, // For demo-specific methods
  ) {}

  async create(createPaymentDto: CreatePaymentDto): Promise<Payment> {
    try {
      // Validate provider availability
      if (!this.providerFactory.isProviderAvailable(createPaymentDto.gateway)) {
        throw new NotValidServerError({
          context: 'PaymentsService.create',
          code: ErrorCodes.INVALID_PAYMENT_GATEWAY,
          public: { message: `Payment gateway ${createPaymentDto.gateway} is not available` },
        });
      }

      // Create payment through strategy
      const paymentInfo = await this.operationsStrategy.createPayment(createPaymentDto);

      // Save to database
      const payment = this.paymentRepository.create({
        ...createPaymentDto,
        gatewayPaymentId: paymentInfo.gatewayPaymentId,
        status: paymentInfo.status,
        gatewayResponse: paymentInfo.rawResponse,
      });

      const savedPayment = await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment created successfully', {
        context: 'PaymentsService.create',
        data: {
          paymentId: savedPayment.id,
          transactionId: savedPayment.transactionId,
          gateway: savedPayment.gateway,
          gatewayPaymentId: paymentInfo.gatewayPaymentId,
        },
      });

      return savedPayment;
    } catch (error) {
      this.monitoringService.error('Failed to create payment', {
        context: 'PaymentsService.create',
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  async processWebhook(gateway: PaymentGateway, webhookData: any): Promise<Payment> {
    try {
      // Process webhook through strategy
      const webhookInfo = await this.operationsStrategy.processWebhook(gateway, webhookData);

      // Find the payment
      const payment = await this.paymentRepository.findOne({
        where: { gatewayPaymentId: webhookInfo.gatewayPaymentId },
      });

      if (!payment) {
        throw new NotValidServerError({
          context: 'PaymentsService.processWebhook',
          code: ErrorCodes.PAYMENT_NOT_FOUND,
          public: { message: 'Payment not found for webhook processing' },
        });
      }

      // Update payment
      payment.status = webhookInfo.status;
      payment.gatewayResponse = webhookInfo.rawResponse;

      const updatedPayment = await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment webhook processed successfully', {
        context: 'PaymentsService.processWebhook',
        data: {
          paymentId: updatedPayment.id,
          transactionId: updatedPayment.transactionId,
          newStatus: updatedPayment.status,
          gateway,
        },
      });

      return updatedPayment;
    } catch (error) {
      this.monitoringService.error('Failed to process payment webhook', {
        context: 'PaymentsService.processWebhook',
        error: error.message,
        data: { gateway },
      });
      throw error;
    }
  }

  async refund(refundDto: RefundDto): Promise<Payment> {
    const payment = await this.findOne(refundDto.paymentId);

    // Validation
    if (payment.status !== PaymentStatus.SUCCESS) {
      throw new NotValidServerError({
        code: ErrorCodes.PAYMENT_NOT_SUCCESSFUL,
        context: 'PaymentsService.refund',
        public: { message: 'Only successful payments can be refunded' },
      });
    }

    if (payment.amount < refundDto.amount) {
      throw new NotValidServerError({
        code: ErrorCodes.REFUND_AMOUNT_EXCEEDS_PAYMENT,
        context: 'PaymentsService.refund',
        public: { message: 'Refund amount exceeds payment amount' },
      });
    }

    try {
      // Process refund through strategy
      const refundResponse = await this.operationsStrategy.processRefund(
        payment.gateway,
        payment.gatewayPaymentId,
        refundDto.amount,
      );

      // Update payment
      payment.status = PaymentStatus.REFUNDED;
      payment.gatewayResponse = {
        ...payment.gatewayResponse,
        refund: refundResponse,
      };

      const updatedPayment = await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment refund processed successfully', {
        context: 'PaymentsService.refund',
        data: {
          paymentId: updatedPayment.id,
          transactionId: updatedPayment.transactionId,
          refundAmount: refundDto.amount,
          gateway: payment.gateway,
        },
      });

      return updatedPayment;
    } catch (error) {
      this.monitoringService.error('Failed to process refund', {
        context: 'PaymentsService.refund',
        error: error.message,
        data: { paymentId: refundDto.paymentId },
      });
      throw error;
    }
  }

  async findAll(query: PaymentQueryDto): Promise<PaginatedResponseDto<Payment>> {
    const { page, limit, gateway, status, userId } = query;
    const skip = (page - 1) * limit;

    const where: Record<string, any> = {};

    if (gateway) where.gateway = gateway;
    if (status) where.status = status;
    if (userId) where.userId = userId;

    const [payments, total] = await this.paymentRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    return {
      data: payments,
      meta: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasPrevious: page > 1,
        hasNext: page < Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({ where: { id } });

    if (!payment) {
      throw new NotValidServerError({
        context: 'PaymentsService.findOne',
        code: ErrorCodes.PAYMENT_NOT_FOUND,
        public: { message: 'Payment not found' },
      });
    }

    return payment;
  }

  async findByTransactionId(transactionId: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({
      where: { transactionId },
      order: { createdAt: 'DESC' },
    });

    if (!payment) {
      throw new NotValidServerError({
        context: 'PaymentsService.findByTransactionId',
        code: ErrorCodes.PAYMENT_NOT_FOUND,
        public: { message: 'Payment not found' },
      });
    }

    return payment;
  }

  async retryFailedPayments(): Promise<void> {
    const failedPayments = await this.paymentRepository.find({
      where: {
        status: PaymentStatus.FAILED,
        retryCount: MoreThanOrEqual(0),
        nextRetryAt: MoreThanOrEqual(new Date()),
      },
    });

    for (const payment of failedPayments) {
      await this.processPaymentRetry(payment);
    }
  }

  private async processPaymentRetry(payment: Payment): Promise<void> {
    if (payment.retryCount >= this.MAX_RETRIES) {
      payment.status = PaymentStatus.EXPIRED;
      await this.paymentRepository.save(payment);
      return;
    }

    try {
      const createPaymentDto: CreatePaymentDto = {
        transactionId: payment.transactionId,
        userId: payment.userId,
        amount: payment.amount,
        currency: payment.currency,
        gateway: payment.gateway,
        description: payment.description,
        receipt: payment.receipt,
      };

      const paymentInfo = await this.operationsStrategy.createPayment(createPaymentDto);

      payment.gatewayPaymentId = paymentInfo.gatewayPaymentId;
      payment.gatewayResponse = paymentInfo.rawResponse;
      payment.status = paymentInfo.status;
      payment.retryCount += 1;
      payment.nextRetryAt = new Date(Date.now() + this.RETRY_DELAY);

      await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment retry successful', {
        context: 'PaymentsService.processPaymentRetry',
        data: {
          paymentId: payment.id,
          transactionId: payment.transactionId,
          retryCount: payment.retryCount,
        },
      });
    } catch (error) {
      payment.retryCount += 1;
      payment.nextRetryAt = new Date(Date.now() + this.RETRY_DELAY);
      await this.paymentRepository.save(payment);

      this.monitoringService.error('Payment retry failed', {
        context: 'PaymentsService.processPaymentRetry',
        error: error.message,
        data: {
          paymentId: payment.id,
          transactionId: payment.transactionId,
          retryCount: payment.retryCount,
        },
      });
    }
  }

  // Demo-specific methods (delegated to demo provider)
  async getDemoStats(): Promise<any> {
    return this.demoProvider.getPaymentStats();
  }

  async clearDemoDatabase(): Promise<{ message: string }> {
    this.demoProvider.clearDemoDatabase();
    return { message: 'Demo database cleared successfully' };
  }

  async setDemoSuccessRate(rate: number): Promise<{ message: string }> {
    this.demoProvider.setSuccessRate(rate);
    return { message: `Demo success rate set to ${rate * 100}%` };
  }

  getAvailableProviders(): PaymentGateway[] {
    return this.providerFactory.getAvailableProviders();
  }
}
