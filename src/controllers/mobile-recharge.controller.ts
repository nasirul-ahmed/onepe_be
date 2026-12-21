import { InitiateRechargeDto } from '@modules/services/mobile-recharge/dto/initiate-recharge.dto';
import { MobileRechargeService } from '@modules/services/mobile-recharge/mobile-recharge.service';
import { OperatorDetectionService } from '@modules/services/mobile-recharge/operator-detection.service';
import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

@Controller('services/mobile-recharge')
@UseGuards(AuthGuard, RateLimitGuard)
@IsAuthenticated(true)
export class MobileRechargeController {
  constructor(
    private readonly rechargeService: MobileRechargeService,
    private readonly opDetectionService: OperatorDetectionService,
  ) {}

  @Post('initiate')
  // Each call places a wallet hold; keyed per user by the guard.
  @RateLimit({ ttl: 300, limit: 10, message: 'Too many recharge attempts, please wait' })
  initiate(@Body() dto: InitiateRechargeDto, @Req() req: AuthenticatedRequest) {
    return this.rechargeService.initiate(dto, req?.user.id);
  }

  @Get('status/:orderId')
  status(@Param('orderId') orderId: string, @Req() req: AuthenticatedRequest) {
    return this.rechargeService.getStatus(orderId, req.user.id);
  }

  @Get('operator')
  @ApiOperation({ summary: 'Detect operator for a mobile number' })
  detectOperator(@Query('number') number: string) {
    return this.opDetectionService.detect(number);
  }
}
