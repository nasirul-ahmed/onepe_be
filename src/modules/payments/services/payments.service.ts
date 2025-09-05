import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { PaginatedResponseDto } from '@shared/dtos/pagination.dto';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';
import { CacheService } from 'src/modules/cache/cache.service';
import { MonitoringService } from 'src/modules/monitoring';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { PaymentQueryDto } from '../dto/payment-query.dto';
import { RefundDto } from '../dto/refund.dto';
import { Payment } from '../entities/payment.entity';
import { IPaymentProvider } from '../interfaces/payment.provider';
import { CashfreeProvider } from '../providers/cashfree.provider';
import { DemoPaymentProvider } from '../providers/demo.provider';
import { RazorpayProvider } from '../providers/razorpay.provider';

@Injectable()
export class PaymentsService {
  private readonly MAX_RETRIES = 3;
  private readonly RETRY_DELAY = 30 * 60 * 1000; // 30 minutes
  private providers = new Map<PaymentGateway, IPaymentProvider>();

  constructor(
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
    private readonly cacheService: CacheService,
    private readonly monitoringService: MonitoringService,
    private readonly razorpayProvider: RazorpayProvider,
    private readonly cashfreeProvider: CashfreeProvider,
    private readonly demoPaymentProvider: DemoPaymentProvider,
  ) {
    this.providers.set(PaymentGateway.RAZORPAY, this.razorpayProvider);
    this.providers.set(PaymentGateway.CASHFREE, this.cashfreeProvider);
    this.providers.set(PaymentGateway.DEMO, this.demoPaymentProvider);
  }

  async create(createPaymentDto: CreatePaymentDto): Promise<Payment> {
    try {
      const provider = this.providers.get(createPaymentDto.gateway);
      const gatewayResponse = await provider.createPayment(createPaymentDto);

      const payment = this.paymentRepository.create({
        ...createPaymentDto,
        gatewayPaymentId: gatewayResponse.id,
        gatewayResponse,
      });

      const savedPayment = await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment created successfully', {
        context: 'PaymentsService',
        data: {
          paymentId: savedPayment.id,
          transactionId: savedPayment.transactionId,
          gateway: savedPayment.gateway,
        },
      });

      return savedPayment;
    } catch (error) {
      this.monitoringService.error('Failed to create payment', {
        context: 'PaymentsService',
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }

  async findAll(query: PaymentQueryDto): Promise<PaginatedResponseDto<Payment>> {
    const { page, limit, gateway, status, userId } = query;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (gateway) {
      where.gateway = gateway;
    }

    if (status) {
      where.status = status;
    }

    if (userId) {
      where.userId = userId;
    }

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
      },
    };
  }

  async findOne(id: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({ where: { id } });

    if (!payment) {
      throw new NotFoundException(ErrorMessages[ErrorCodes.PAYMENT_NOT_FOUND]);
    }

    return payment;
  }

  async findByTransactionId(transactionId: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({
      where: { transactionId },
      order: { createdAt: 'DESC' },
    });

    if (!payment) {
      throw new NotFoundException(ErrorMessages[ErrorCodes.PAYMENT_NOT_FOUND]);
    }

    return payment;
  }

  async processWebhook(gateway: PaymentGateway, webhookData: any): Promise<Payment> {
    try {
      const provider = this.providers.get(gateway);
      const processedWebhook = await provider.processWebhook(webhookData);

      // Find the payment by gateway payment ID
      const payment = await this.paymentRepository.findOne({
        where: { gatewayPaymentId: processedWebhook.payload.payment.entity.id },
      });

      if (!payment) {
        throw new NotFoundException(ErrorMessages[ErrorCodes.PAYMENT_NOT_FOUND]);
      }

      // Update payment status based on webhook
      payment.status = this.mapGatewayStatusToPaymentStatus(processedWebhook.payload.payment.entity.status, gateway);
      payment.gatewayResponse = processedWebhook;

      const updatedPayment = await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment webhook processed successfully', {
        context: 'PaymentsService',
        data: {
          paymentId: updatedPayment.id,
          transactionId: updatedPayment.transactionId,
          newStatus: updatedPayment.status,
        },
      });

      return updatedPayment;
    } catch (error) {
      this.monitoringService.error('Failed to process payment webhook', {
        context: 'PaymentsService',
        error: error.message,
        data: { gateway },
      });
      throw error;
    }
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
      if (payment.retryCount >= this.MAX_RETRIES) {
        payment.status = PaymentStatus.EXPIRED;
        await this.paymentRepository.save(payment);
        continue;
      }

      try {
        const provider = this.providers.get(payment.gateway);
        const gatewayResponse = await provider.createPayment({
          transactionId: payment.transactionId,
          userId: payment.userId,
          amount: payment.amount,
          currency: payment.currency,
          gateway: payment.gateway,
          description: payment.description,
          receipt: payment.receipt,
        });

        payment.gatewayPaymentId = gatewayResponse.id;
        payment.gatewayResponse = gatewayResponse;
        payment.status = PaymentStatus.PENDING;
        payment.retryCount += 1;
        payment.nextRetryAt = new Date(Date.now() + this.RETRY_DELAY);

        await this.paymentRepository.save(payment);

        this.monitoringService.info('Payment retry successful', {
          context: 'PaymentsService',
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
          context: 'PaymentsService',
          error: error.message,
          data: {
            paymentId: payment.id,
            transactionId: payment.transactionId,
            retryCount: payment.retryCount,
          },
        });
      }
    }
  }

  async refund(refundDto: RefundDto): Promise<Payment> {
    const payment = await this.findOne(refundDto.paymentId);

    if (payment.status !== PaymentStatus.SUCCESS) {
      throw new BadRequestException(ErrorMessages[ErrorCodes.PAYMENT_NOT_SUCCESSFUL]);
    }

    if (payment.amount < refundDto.amount) {
      throw new BadRequestException(ErrorMessages[ErrorCodes.REFUND_AMOUNT_EXCEEDS_PAYMENT]);
    }

    try {
      const provider = this.providers.get(payment.gateway);
      const refundResponse = await provider.refundPayment(payment.gatewayPaymentId, refundDto.amount);

      payment.status = PaymentStatus.REFUNDED;
      payment.gatewayResponse = {
        ...payment.gatewayResponse,
        refund: refundResponse,
      };

      const updatedPayment = await this.paymentRepository.save(payment);

      this.monitoringService.info('Payment refund processed successfully', {
        context: 'PaymentsService',
        data: {
          paymentId: updatedPayment.id,
          transactionId: updatedPayment.transactionId,
          refundAmount: refundDto.amount,
        },
      });

      return updatedPayment;
    } catch (error) {
      this.monitoringService.error('Failed to process refund', {
        context: 'PaymentsService',
        error: error.message,
        data: { paymentId: refundDto.paymentId },
      });
      throw error;
    }
  }

  private mapGatewayStatusToPaymentStatus(gatewayStatus: string, gateway: PaymentGateway): PaymentStatus {
    const statusMappings = {
      [PaymentGateway.RAZORPAY]: {
        created: PaymentStatus.PENDING,
        authorized: PaymentStatus.SUCCESS,
        captured: PaymentStatus.SUCCESS,
        refunded: PaymentStatus.REFUNDED,
        failed: PaymentStatus.FAILED,
      },
      [PaymentGateway.CASHFREE]: {
        INITIALIZED: PaymentStatus.PENDING,
        ACTIVE: PaymentStatus.PENDING,
        SUCCESS: PaymentStatus.SUCCESS,
        FAILED: PaymentStatus.FAILED,
        CANCELLED: PaymentStatus.FAILED,
      },
      [PaymentGateway.DEMO]: {
        pending: PaymentStatus.PENDING,
        success: PaymentStatus.SUCCESS,
        failed: PaymentStatus.FAILED,
        refunded: PaymentStatus.REFUNDED,
        expired: PaymentStatus.EXPIRED,
      },
    };

    return statusMappings[gateway][gatewayStatus] || PaymentStatus.FAILED;
  }

  // Demo-specific methods for development
  async getDemoStats(): Promise<any> {
    if (!this.demoPaymentProvider) {
      throw new BadRequestException('Demo provider not available');
    }
    return this.demoPaymentProvider.getPaymentStats();
  }

  async clearDemoDatabase(): Promise<{ message: string }> {
    if (!this.demoPaymentProvider) {
      throw new BadRequestException('Demo provider not available');
    }
    this.demoPaymentProvider.clearDemoDatabase();
    return { message: 'Demo database cleared successfully' };
  }

  async setDemoSuccessRate(rate: number): Promise<{ message: string }> {
    if (!this.demoPaymentProvider) {
      throw new BadRequestException('Demo provider not available');
    }
    this.demoPaymentProvider.setSuccessRate(rate);
    return { message: `Demo success rate set to ${rate * 100}%` };
  }

  getAvailableProviders(): PaymentGateway[] {
    return Array.from(this.providers.keys());
  }
}
