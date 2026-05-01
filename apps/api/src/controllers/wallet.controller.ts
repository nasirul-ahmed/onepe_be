import { PaymentsService } from '@modules/payments/services/payments.service';
import { WalletLedgerService } from '@modules/wallet/wallet-ledger.service';
import { WalletService } from '@modules/wallet/wallet.service';
import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { Currency } from '@shared/enums/wallet.enum';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { AuthGuard } from '@shared/guards/auth.guard';
import { generateUUid } from '@shared/helpers/utils';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { InitiateTopupResponseDto, ReserveDto } from '../dtos/wallet.dto';

@Controller('wallet')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class WalletController {
  constructor(
    private readonly walletService: WalletService,
    private readonly ledgerService: WalletLedgerService,
    private readonly paymentsService: PaymentsService,
  ) {}

  @Get('balance')
  async getWalletBalance(@Req() req: AuthenticatedRequest) {
    console.log(req.user.id)
    return this.walletService.getWalletBalance(req.user.id);
  }

  @Post('reserve')
  async reserveBalance(@Req() req: AuthenticatedRequest, @Body() body: ReserveDto) {
    const userId = req.user?.id;
    return this.walletService.reserveBalance(userId, body.amount, body.transactionId, body.description);
  }

  @Post('trasaction-history')
  async getHistory(@Req() req: AuthenticatedRequest, @Body() body: PaginationRequestDto) {
    const userId = req.user?.id;
    return this.walletService.getTransactions(userId, body.page, body.limit);
  }

  @Post('topup-initiate')
  async initiateTopup(
    @Req() req: AuthenticatedRequest,
    @Body() body: { amount: number },
  ): Promise<InitiateTopupResponseDto> {
    const userId = req.user.id;
    const amount = Number(body.amount);

    if (!amount || amount <= 0 || amount > 50000) {
      throw new NotValidClientError({
        context: 'WalletController.initiateTopup',
        message: 'Invalid amount. Must be between 1 and 50000.',
        code: ErrorCodes.INVALID_AMOUNT,
      });
    }

    const referenceId = generateUUid();

    const payload = {
      referenceId,
      userId,
      amount,
      gateway: PaymentGateway.CASHFREE, // dynamic later
      currency: Currency.INR,
      description: 'Wallet top-up',
    };

    if (payload.gateway === PaymentGateway.CASHFREE) {
      payload['phone'] = req.user.phone;
    }

    const response = await this.paymentsService.createOrder(payload);

    return {
      ...response,
      amount: Number(response.amount),
      currency: response.currency as Currency,
    };
  }
}
