import { Controller, Get, Param, Query, Request, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RolesGuard } from '@shared/guards/roles.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { GetTransactionsQueryDto, GetWalletTransactionsQueryDto } from './dtos/query-transactions.dto';
import { TransactionPaginatedResponseDto } from './dtos/transaction-response.dto';
import { TransactionsService } from './transactions.service';

@ApiTags('Transactions')
@ApiBearerAuth()
@UseGuards(AuthGuard, RolesGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Get()
  @ApiOperation({ summary: 'Get user transactions' })
  @ApiResponse({ status: 200, description: 'Transactions found', type: TransactionPaginatedResponseDto })
  async getUserTransactions(@Request() req: AuthenticatedRequest, @Query() query: GetTransactionsQueryDto) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }

    const startDate = query.startDate ? new Date(query.startDate) : undefined;
    const endDate = query.endDate ? new Date(query.endDate) : undefined;

    return this.transactionsService.getUserTransactions(
      req.authUser.id,
      query.page,
      query.limit,
      query.type,
      query.status,
      startDate,
      endDate,
    );
  }

  @Get('wallet/:walletId')
  @ApiOperation({ summary: 'Get wallet transactions' })
  @ApiResponse({ status: 200, description: 'Wallet transactions found', type: TransactionPaginatedResponseDto })
  async getWalletTransactions(
    @Request() req: AuthenticatedRequest,
    @Param('walletId') walletId: string,
    @Query() query: GetWalletTransactionsQueryDto,
  ) {
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.transactionsService.getWalletTransactions(walletId, query.page, query.limit);
  }
}
