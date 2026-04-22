import { WalletService } from '@modules/wallet/wallet.service';
import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { ReserveDto } from '../dtos/wallet.dto';

@Controller('wallet')
@UseGuards(AuthGuard)
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Post('balance')
  async getWalletBalance(@Body() body: { userId: string }) {
    return this.walletService.getWalletBalance(body.userId);
  }

  @Post('reserve')
  async reserveBalance(@Req() req: AuthenticatedRequest, @Body() body: ReserveDto) {
    const userId = req.user?.id;
    return this.walletService.reserveBalance(userId, body.amount, body.transactionId, body.description);
  }

  @Post('transactions')
  async getTransactionHistory(
    @Req() req: AuthenticatedRequest,
    @Body() body: { userId: string; page?: number; limit?: number },
  ) {
    const userId = req.user?.id;
    return this.walletService.getTransactions(userId, body.page, body.limit);
  }
}
