import { PaymentsService } from '@modules/payments/payments.service';
import { WalletLedgerService } from '@modules/wallet/wallet-ledger.service';
import { WalletService } from '@modules/wallet/wallet.service';
import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ErrorCodes } from '@shared/constants';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { SkipSerialization } from '@shared/decorators/skip-serialization.decorator';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { Currency } from '@shared/enums/wallet.enum';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { hasWholePaise, rupeesToPaise } from '@shared/helpers/money';
import { generateUUid } from '@shared/helpers/utils';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { InitiateTopupDto, InitiateTopupResponseDto } from '../dtos/wallet.dto';

@Controller('wallet')
@UseGuards(AuthGuard, RateLimitGuard)
@IsAuthenticated(true)
export class WalletController {
  constructor(
    private readonly walletService: WalletService,
    private readonly ledgerService: WalletLedgerService,
    private readonly paymentsService: PaymentsService,
  ) {}

  /** Status of one of the caller's top-ups, for the checkout UI to poll (M6). 404 if missing or not theirs. */
  @Get('topup/:topupId')
  @SkipSerialization() // plain literal
  async getTopupStatus(@Req() req: AuthenticatedRequest, @Param('topupId') topupId: string) {
    return this.paymentsService.getTopupStatus(req.user.id, { topupId });
  }

  /** Same, by gateway order id: Cashfree's return_url only carries `{order_id}`. */
  @Get('topup/by-order/:gatewayOrderId')
  @SkipSerialization()
  async getTopupStatusByOrder(@Req() req: AuthenticatedRequest, @Param('gatewayOrderId') gatewayOrderId: string) {
    return this.paymentsService.getTopupStatus(req.user.id, { gatewayOrderId });
  }

  @Get('balance')
  @SkipSerialization() // getWalletBalance returns a field-by-field literal, no entity
  async getWalletBalance(@Req() req: AuthenticatedRequest) {
    return this.walletService.getWalletBalance(req.user.id);
  }

  // @Post('reserve')
  // async reserveBalance(@Req() req: AuthenticatedRequest, @Body() body: ReserveDto) {
  //   const userId = req.user?.id;
  //   return this.walletService.reserveBalance(userId, body.amount, body.transactionId, body.description);
  // }

  @Post('trasaction-history')
  async getHistory(@Req() req: AuthenticatedRequest, @Body() body: PaginationRequestDto) {
    const userId = req.user?.id;
    return this.walletService.getTransactions(userId, body.page, body.limit);
  }

  @Post('topup-history')
  @UseInterceptors(ClassSerializerInterceptor)
  async getTopupHistory(@Req() req: AuthenticatedRequest, @Body() body: PaginationRequestDto) {
    const userId = req.user?.id;
    return this.walletService.getWalletTopupHistory(userId, body.page, body.limit);
  }

  @Post('topup-initiate')
  // Each call creates a gateway order; keyed per user by the guard.
  @RateLimit({ ttl: 300, limit: 10, message: 'Too many top-up attempts, please wait' })
  async initiateTopup(
    @Req() req: AuthenticatedRequest,
    @Body() body: InitiateTopupDto,
  ): Promise<InitiateTopupResponseDto> {
    const { id: userId, phone } = req.user;
    const amountInRupees = Number(body.amount);

    // Input is rupees; at most 2 decimals so it converts to whole paise without rounding.
    if (!amountInRupees || amountInRupees < 1 || amountInRupees > 50000 || !hasWholePaise(amountInRupees)) {
      throw new NotValidClientError({
        context: 'WalletController.initiateTopup',
        message: 'Invalid amount. Must be between 1 and 50000 rupees, with at most 2 decimal places.',
        code: ErrorCodes.INVALID_AMOUNT,
      });
    }

    // The single rupees → paise conversion for top-ups. Everything downstream (adapters, wallet_topups,
    // the webhook credit) is paise.
    const amount = rupeesToPaise(amountInRupees);

    const referenceId = generateUUid();

    const payload = {
      userId,
      clientRequestId: body.clientRequestId,
      amount,
      phone,
      referenceId,
      currency: Currency.INR,
      description: 'Wallet top-up',
      gateway: this.paymentsService.defaultGateway(), // PAYMENTS_DEFAULT_GATEWAY
    };

    // if (payload.gateway === PaymentGateway.CASHFREE) {
    //   payload['phone'] = req.user.phone;
    // }

    const response = await this.paymentsService.createOrder(payload);

    return {
      ...response,
      currency: response.currency as Currency,
    };
  }
}
