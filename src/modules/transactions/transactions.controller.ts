import { Controller, Get, Param, Query, Request, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RolesGuard } from '@shared/guards/roles.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { Transaction } from './entities/transaction.entity';
import { TransactionsService } from './transactions.service';

@ApiTags('Transactions')
@ApiBearerAuth()
@UseGuards(AuthGuard, RolesGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Get()
  @ApiOperation({ summary: 'Get user transactions' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'type', required: false, enum: TransactionType })
  @ApiQuery({ name: 'status', required: false, enum: TransactionStatus })
  @ApiQuery({ name: 'startDate', required: false, type: Date })
  @ApiQuery({ name: 'endDate', required: false, type: Date })
  @ApiResponse({ status: 200, description: 'Transactions found', type: [Transaction] })
  async getUserTransactions(
    @Request() req: AuthenticatedRequest,
    @Query('page') page = 1,
    @Query('limit') limit = 10,
    @Query('type') type?: TransactionType,
    @Query('status') status?: TransactionStatus,
    @Query('startDate') startDate?: Date,
    @Query('endDate') endDate?: Date,
  ) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.transactionsService.getUserTransactions(req.authUser.id, page, limit, type, status, startDate, endDate);
  }

  @Get('wallet/:walletId')
  @ApiOperation({ summary: 'Get wallet transactions' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Wallet transactions found', type: [Transaction] })
  async getWalletTransactions(
    @Request() req: AuthenticatedRequest,
    @Param('walletId') walletId: string,
    @Query('page') page = 1,
    @Query('limit') limit = 10,
  ) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.transactionsService.getWalletTransactions(walletId, page, limit);
  }
}
