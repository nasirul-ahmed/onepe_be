import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Request,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { UserOnly } from '@shared/decorators/auth.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { RolesGuard } from '@shared/guards/roles.guard';
import { SecurityGuard } from '@shared/guards/security.guard';
import { UserAuthGuard } from '@shared/guards/user-auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { TransactionPaginatedResponseDto } from '../transactions/dtos/transaction-response.dto';
import { GetWalletTransactionsQueryDto } from './dtos/query-wallet-transactions.dto';
import { SetPinDto, TransferDto } from './dtos/wallet.dto';
import { Wallet } from './entities/wallet.entity';
import { WalletService } from './wallet.service';

@ApiTags('Wallet')
@ApiBearerAuth()
@UserOnly()
@UseGuards(SecurityGuard, AuthGuard, RolesGuard, UserAuthGuard, RateLimitGuard)
@RateLimit({ ttl: 60, limit: 50 }) // Applied to ALL wallet routes
@Controller('wallet')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get()
  @ApiOperation({ summary: 'Get user wallet' })
  @ApiResponse({ status: 200, description: 'Wallet found', type: Wallet })
  async getWallet(@Request() req: AuthenticatedRequest): Promise<Wallet> {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.walletService.getWallet(req.authUser.id);
  }

  @Post('pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set wallet PIN' })
  @ApiResponse({ status: 200, description: 'PIN set successfully' })
  async setPin(@Request() req: AuthenticatedRequest, @Body() setPinDto: SetPinDto) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.walletService.setPin(req.authUser.id, setPinDto.pin);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Get wallet transactions' })
  @ApiResponse({ status: 200, description: 'Transactions found', type: TransactionPaginatedResponseDto })
  async getTransactions(@Request() req: AuthenticatedRequest, @Query() query: GetWalletTransactionsQueryDto) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.walletService.getTransactions(req.authUser.id, query.page, query.limit);
  }

  @Post('transfer')
  @ApiOperation({ summary: 'Transfer funds to another user' })
  @ApiResponse({ status: 200, description: 'Transfer successful' })
  async transferFunds(@Request() req: AuthenticatedRequest, @Body() transferDto: TransferDto) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.walletService.transferFunds(
      req.authUser.id,
      transferDto.receiverId,
      transferDto.amount,
      transferDto.pin,
      transferDto.description,
    );
  }
}
