import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { ServiceOrderService } from '@modules/service-order/service-order.service';
import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { ServiceOrderHistoryQueryDto } from '../dtos/service-order.dto';

@ApiTags('Service Orders')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
@Controller('service-orders')
export class ServiceOrderController {
  constructor(private readonly service: ServiceOrderService) {}

  // Single status endpoint for recharge, DTH, FASTag — everything
  @Get(':orderId')
  @ApiOperation({ summary: 'Get order status by ID — works for any service type' })
  getStatus(@Param('orderId') orderId: string, @Req() req: AuthenticatedRequest) {
    return this.service.getStatus(orderId, req.user.id);
  }

  // Full transaction history across all services — for home screen / history tab
  @Get()
  @ApiOperation({ summary: 'Paginated order history across all services' })
  getHistory(@Req() req: AuthenticatedRequest, @Query() query: ServiceOrderHistoryQueryDto) {
    return this.service.getHistory(req.user.id, query.page, query.limit);
  }

  // Admin / internal — provider health
  @Get('admin/provider-stats')
  @ApiOperation({ summary: 'Provider success rate stats' })
  providerStats() {
    return this.service.getProviderStats();
  }
}
