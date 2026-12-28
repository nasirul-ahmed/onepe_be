import { AppServices } from '@modules/app-services/app-services.service';
import { AppService } from '@modules/database/entities/app-service';
import { BillQuote } from '@modules/database/entities/bill-quote.entity';
import { Biller } from '@modules/database/entities/biller.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { FetchedBill } from '@modules/provider/interfaces/provider.interface';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { OrderPlacementService } from '@modules/service-order/order-placement.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCode, ErrorCodes } from '@shared/constants/error-codes';
import { ClientError } from '@shared/errors/client/client.error';
import { formatPaise, rupeesToPaise } from '@shared/helpers/money';
import { EntityManager, Repository } from 'typeorm';
import { BillersService } from './billers.service';
import { FetchBillDto, PayBillDto } from './dto/bill-payment.dto';

/** After this the bill is asked for again: it may have been paid elsewhere, or a late fee added. */
export const QUOTE_VALID_MINUTES = 15;

/** What the order history and reports call it. A category added later in the CMS is a plain bill payment. */
const SERVICE_TYPES: Record<string, ServiceType> = {
  dth: ServiceType.DTH,
  fastag: ServiceType.FASTAG,
  electricity: ServiceType.ELECTRICITY,
  water: ServiceType.WATER_BILL,
  gas: ServiceType.GAS_BILL,
  'credit-card': ServiceType.CREDIT_CARD_BILL,
  insurance: ServiceType.INSURANCE,
  education: ServiceType.EDUCATION,
};
export const serviceTypeFor = (billerCategory: string) => SERVICE_TYPES[billerCategory] ?? ServiceType.BILL_PAYMENT;

/** Orders whose money is held or gone. */
const OPEN = [ServiceOrderStatus.INITIATED, ServiceOrderStatus.PROCESSING, ServiceOrderStatus.PENDING];

const refuse = (code: ErrorCode, message: string, httpCode = HttpStatus.CONFLICT) =>
  new ClientError({ context: BillPaymentService.name, code, httpCode, public: { message } });

/**
 * Pays any bill, for every service whose screen is `bill_payment`: choose a company, fetch the bill, pay it.
 *
 * Money rules: one quote pays for at most one order (`UQ_service_orders_bill_quote`), one confirmation creates at most
 * one order (`UQ_service_orders_user_client_request`), and the amount is the quote's, or inside the quote's limits when
 * the user chooses it. Holding the money and everything after it is the same as for recharges.
 */
@Injectable()
export class BillPaymentService {
  constructor(
    private readonly appServices: AppServices,
    private readonly billers: BillersService,
    private readonly providers: ProviderFactory,
    private readonly placement: OrderPlacementService,
    private readonly monitor: MonitoringService,
    @InjectRepository(BillQuote) private readonly quotes: Repository<BillQuote>,
  ) {}

  async listBillers(slug: string) {
    const service = await this.billService(slug);
    const billers = await this.billers.listForSale(service.billerCategory!);
    return billers.map(({ id, name, region, fields, amountMode }) => ({ id, name, region, fields, amountMode }));
  }

  async fetchBill(dto: FetchBillDto, userId: string) {
    const service = await this.billService(dto.service);
    const biller = await this.billers.getForSale(dto.billerId, service.billerCategory!);
    const inputs = this.checkInputs(biller, dto.inputs);
    const customerNumber = inputs[biller.fields[0].name];

    const provider = this.providers.billProvider(biller.providerCode);
    // The amount is as old as the question, not the answer: a payment that settles in between makes it out of date.
    const askedAt = new Date();
    let bill: FetchedBill;
    try {
      if (!provider) throw new Error(`Provider ${biller.providerCode} is not installed`);
      bill = await provider.fetchBill({ billerCode: biller.code, customerNumber, inputs });
    } catch (error) {
      this.monitor.error('Fetching a bill failed', { context: BillPaymentService.name, error });
      throw refuse(
        ErrorCodes.BILL_FETCH_FAILED,
        `${biller.name} isn't answering right now. Please try again in a few minutes.`,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!bill.found) {
      throw refuse(ErrorCodes.BILL_NOT_FOUND, 'No bill found. Check the number, or there may be nothing to pay now.');
    }
    if (bill.billNumber) await this.refusePaidBill(this.quotes.manager, userId, biller.id, bill.billNumber);

    const quote = await this.quotes.save(
      this.quotes.create({
        userId,
        billerId: biller.id,
        serviceSlug: service.slug,
        customerNumber,
        inputs,
        customerName: bill.customerName,
        billNumber: bill.billNumber,
        dueDate: bill.dueDate,
        amountMode: biller.amountMode,
        amount: bill.amount === null ? null : bill.amount.toFixed(2),
        minAmount: bill.minAmount.toFixed(2),
        maxAmount: bill.maxAmount.toFixed(2),
        details: bill.details,
        createdAt: askedAt,
        expiresAt: new Date(askedAt.getTime() + QUOTE_VALID_MINUTES * 60_000),
      }),
    );
    return this.view(quote, biller);
  }

  /** `madeAt` is set when an earlier send of the request had already created the order. */
  async pay(dto: PayBillDto, userId: string): Promise<{ orderId: string; madeAt?: Date }> {
    // A retry of a request that already created its order: answer with that order, whatever has changed since.
    const earlier = await this.placement.findEarlier(userId, dto.clientRequestId);
    if (earlier) return this.replay(earlier, dto);

    const quote = await this.quotes.findOne({ where: { id: dto.quoteId, userId }, relations: ['biller'] });
    if (!quote) throw refuse(ErrorCodes.BILL_QUOTE_EXPIRED, 'Please fetch the bill again.');
    if (quote.expiresAt.getTime() <= Date.now()) {
      throw refuse(
        ErrorCodes.BILL_QUOTE_EXPIRED,
        'This bill was fetched a while ago, so it must be checked again. You have not been charged.',
      );
    }

    // Staff may have switched the service, the company or its provider off since the bill was fetched.
    const service = await this.billService(quote.serviceSlug);
    const biller = await this.billers.getForSale(quote.billerId, service.billerCategory!);
    const serviceType = serviceTypeFor(biller.category);
    if (!this.providers.canTakeNewOrders(serviceType, biller.providerCode)) {
      throw refuse(
        ErrorCodes.RECHARGES_UNAVAILABLE,
        'Bill payments are temporarily unavailable. You have not been charged.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const amountPaise = this.checkAmount(quote, dto.amount);
    const { order, repeated } = await this.placement.place({
      userId,
      clientRequestId: dto.clientRequestId,
      serviceType,
      targetIdentifier: quote.customerNumber,
      amountPaise,
      description: `${biller.name} · ${quote.customerNumber}`,
      billQuoteId: quote.id,
      metadata: {
        serviceSlug: service.slug,
        serviceName: service.name,
        billerId: biller.id,
        billerCode: biller.code,
        billerName: biller.name,
        providerCode: biller.providerCode,
        ...(quote.billNumber && { billNumber: quote.billNumber }),
      },
      personalData: { inputs: quote.inputs, ...(quote.customerName && { customerName: quote.customerName }) },
      verify: async (manager) => {
        await this.refuseUsedQuote(manager, quote.id);
        await this.refuseOpenOrder(manager, userId, biller.id, quote.customerNumber);
        if (quote.billNumber) await this.refusePaidBill(manager, userId, biller.id, quote.billNumber);
        await this.refuseOutdatedQuote(manager, quote);
      },
    });
    return repeated ? this.replay(order, dto) : { orderId: order.id };
  }

  /** The order an earlier send of this request created. The id must not be reused for a different payment. */
  private replay(order: ServiceOrder, dto: PayBillDto): { orderId: string; madeAt: Date } {
    if (order.billQuoteId !== dto.quoteId || rupeesToPaise(order.amount) !== rupeesToPaise(dto.amount)) {
      throw refuse(ErrorCodes.REQUEST_ID_REUSED, 'This request was already used for a different payment.');
    }
    return { orderId: order.id, madeAt: order.createdAt };
  }

  private async billService(slug: string): Promise<AppService> {
    const service = await this.appServices.getLive(slug);
    if (service?.screen === 'bill_payment' && service.billerCategory) return service;
    throw refuse(ErrorCodes.APP_SERVICE_OFF, 'This service is not available right now. You have not been charged.');
  }

  private checkInputs(biller: Biller, raw: Record<string, unknown>): Record<string, string> {
    const inputs: Record<string, string> = {};
    for (const field of biller.fields) {
      const value = String(raw[field.name] ?? '')
        .trim()
        .toUpperCase();
      if (value.length > field.maxLength || !new RegExp(field.pattern).test(value)) {
        throw refuse(ErrorCodes.BILL_INPUT_INVALID, `${field.label}: ${field.hint}`, HttpStatus.UNPROCESSABLE_ENTITY);
      }
      inputs[field.name] = value;
    }
    return inputs;
  }

  private checkAmount(quote: BillQuote, amount: number): number {
    const paise = rupeesToPaise(amount);
    const min = rupeesToPaise(quote.minAmount);
    const max = rupeesToPaise(quote.maxAmount);
    if (paise > 0 && paise >= min && paise <= max) return paise;
    throw refuse(
      ErrorCodes.INVALID_AMOUNT,
      min === max
        ? `The bill is ${formatPaise(min)} and must be paid in full.`
        : `Enter an amount between ${formatPaise(min)} and ${formatPaise(max)}.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  /** The unique index would stop it too; this gives a clear answer. */
  private async refuseUsedQuote(m: EntityManager, billQuoteId: string): Promise<void> {
    if (await m.existsBy(ServiceOrder, { billQuoteId })) {
      throw refuse(ErrorCodes.BILL_QUOTE_EXPIRED, 'This bill was already used for a payment. Please fetch it again.');
    }
  }

  /** Two fetches of one bill, both paid: the first is still on its way, so the second must wait for its result. */
  private async refuseOpenOrder(m: EntityManager, userId: string, billerId: string, number: string): Promise<void> {
    const open = await m
      .createQueryBuilder(ServiceOrder, 'o')
      .where('o.userId = :userId AND o.targetIdentifier = :number AND o.status IN (:...open)', {
        userId,
        number,
        open: OPEN,
      })
      .andWhere(`o.metadata->>'billerId' = :billerId`, { billerId })
      .getExists();
    if (open) {
      throw refuse(
        ErrorCodes.BILL_IN_PROGRESS,
        'A payment for this number is still being processed. See History for its result.',
      );
    }
  }

  /**
   * Something was paid to this number after the quote was made, so its amount and limits no longer hold. This is what
   * protects bills without a bill number (credit cards, DTH, FASTag).
   */
  private async refuseOutdatedQuote(m: EntityManager, quote: BillQuote): Promise<void> {
    const paidSince = await m
      .createQueryBuilder(ServiceOrder, 'o')
      .where('o.userId = :userId AND o.targetIdentifier = :number AND o.status = :success', {
        userId: quote.userId,
        number: quote.customerNumber,
        success: ServiceOrderStatus.SUCCESS,
      })
      .andWhere(`o.metadata->>'billerId' = :billerId AND o.completedAt >= :quotedAt`, {
        billerId: quote.billerId,
        quotedAt: quote.createdAt,
      })
      .getExists();
    if (paidSince) {
      throw refuse(
        ErrorCodes.BILL_QUOTE_EXPIRED,
        'You have paid this number since you opened this bill, so it must be checked again. You have not been charged.',
      );
    }
  }

  private async refusePaidBill(m: EntityManager, userId: string, billerId: string, billNumber: string): Promise<void> {
    const paid = await m
      .createQueryBuilder(ServiceOrder, 'o')
      .where('o.userId = :userId AND o.status = :success', { userId, success: ServiceOrderStatus.SUCCESS })
      .andWhere(`o.metadata->>'billerId' = :billerId AND o.metadata->>'billNumber' = :billNumber`, {
        billerId,
        billNumber,
      })
      .getExists();
    if (paid) throw refuse(ErrorCodes.BILL_ALREADY_PAID, 'You have already paid this bill. There is nothing to pay.');
  }

  private view(quote: BillQuote, biller: Biller) {
    return {
      quoteId: quote.id,
      billerName: biller.name,
      customerNumber: quote.customerNumber,
      customerName: quote.customerName,
      billNumber: quote.billNumber,
      dueDate: quote.dueDate,
      amountMode: quote.amountMode,
      amount: quote.amount === null ? null : Number(quote.amount),
      minAmount: Number(quote.minAmount),
      maxAmount: Number(quote.maxAmount),
      details: quote.details,
      expiresAt: quote.expiresAt,
    };
  }
}
