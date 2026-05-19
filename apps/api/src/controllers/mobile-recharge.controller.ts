import { InitiateRechargeDto } from '@modules/services/mobile-recharge/dto/initiate-recharge.dto';
import { MobileRechargeService } from '@modules/services/mobile-recharge/mobile-recharge.service';
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

@Controller('services/mobile-recharge')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class MobileRechargeController {
  constructor(private readonly rechargeService: MobileRechargeService) {}

  @Post('initiate')
  initiate(@Body() dto: InitiateRechargeDto, @Req() req: AuthenticatedRequest) {
    return this.rechargeService.initiate(dto, req?.user.id);
  }

  @Get('status/:orderId')
  status(@Param('orderId') orderId: string, @Req() req: AuthenticatedRequest) {
    return this.rechargeService.getStatus(orderId, req.user.id);
  }
}
