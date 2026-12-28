import { BillPaymentService } from '@modules/services/bills/bill-payment.service';
import { FetchBillDto, ListBillersQueryDto, PayBillDto } from '@modules/services/bills/dto/bill-payment.dto';
import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

/** Bill payments for every service on the `bill_payment` screen. Order status: GET /service-orders/:orderId. */
@ApiTags('Bills')
@Controller('bills')
@UseGuards(AuthGuard, RateLimitGuard)
@IsAuthenticated(true)
export class BillsController {
  constructor(private readonly bills: BillPaymentService) {}

  @Get('billers')
  @ApiOperation({ summary: 'Companies that can be paid for a service' })
  async billers(@Query() query: ListBillersQueryDto) {
    return { billers: await this.bills.listBillers(query.service) };
  }

  @Post('fetch')
  @HttpCode(200)
  // A bill shows a customer's name, so nobody may try numbers one after another.
  @RateLimit({ ttl: 300, limit: 15, message: 'Too many bill requests, please wait a few minutes' })
  @ApiOperation({ summary: 'Get the bill to pay' })
  fetch(@Body() dto: FetchBillDto, @Req() req: AuthenticatedRequest) {
    return this.bills.fetchBill(dto, req.user.id);
  }

  @Post('pay')
  // Each call places a wallet hold; keyed per user by the guard.
  @RateLimit({ ttl: 300, limit: 10, message: 'Too many payment attempts, please wait' })
  @ApiOperation({ summary: 'Pay a fetched bill from the wallet' })
  pay(@Body() dto: PayBillDto, @Req() req: AuthenticatedRequest) {
    return this.bills.pay(dto, req.user.id);
  }
}
