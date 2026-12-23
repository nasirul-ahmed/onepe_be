import { DemoPaymentsService } from '@modules/payments/demo-payments.service';
import { Body, Controller, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { SkipSerialization } from '@shared/decorators/skip-serialization.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import type { FastifyReply } from 'fastify';
import { CompleteDemoPaymentDto } from '../dtos/demo-payment.dto';

/**
 * Dev-only stand-in for the gateway's checkout page (M5). Answers 404 unless the demo gateway is loaded, and the
 * demo gateway never loads in production (PaymentProviderFactory refuses to boot).
 */
@ApiTags('Demo payments (dev only)')
@Controller('demo/payments')
@UseGuards(AuthGuard, RateLimitGuard)
@IsAuthenticated(true)
export class DemoPaymentsController {
  constructor(private readonly demoPayments: DemoPaymentsService) {}

  @Post(':gatewayOrderId/complete')
  @HttpCode(200)
  @SkipSerialization() // plain result literal
  @RateLimit({ ttl: 300, limit: 30, message: 'Too many demo payment completions, please wait' })
  @ApiOperation({ summary: 'Simulate the gateway outcome for one of your demo top-ups' })
  async complete(
    @Req() req: AuthenticatedRequest,
    @Param('gatewayOrderId') gatewayOrderId: string,
    @Body() body: CompleteDemoPaymentDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.demoPayments.complete(req.user.id, gatewayOrderId, body);
    if (result.scheduledInMs !== undefined) reply.status(202);
    return result;
  }
}
