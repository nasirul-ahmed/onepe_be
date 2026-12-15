import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { InvitationsService } from './services/invitations.service';

// NOTE: InvitationsModule is intentionally not imported in AppModule (parked pending referral redesign).
@ApiTags('Referrals')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@IsAuthenticated(true)
@Controller('referrals')
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get('code')
  @ApiOperation({ summary: 'Get or generate user referral code' })
  async getReferralCode(@Request() req: AuthenticatedRequest) {
    const code = await this.invitationsService.generateUserReferralCode(req.user.id);
    return { referralCode: code };
  }

  @Post('invite')
  @ApiOperation({ summary: 'Send invitation to email or phone' })
  async sendInvitation(@Request() req: AuthenticatedRequest, @Body() body: { email?: string; phone?: string }) {
    return this.invitationsService.sendInvitation(req.user.id, body.email, body.phone);
  }

  @Post('accept/:referralCode')
  @ApiOperation({ summary: 'Accept a referral code' })
  async acceptReferral(@Request() req: AuthenticatedRequest, @Param('referralCode') referralCode: string) {
    return this.invitationsService.acceptInvitation(referralCode, req.user.id);
  }

  @Get('info')
  @ApiOperation({ summary: 'Get user referral information and stats' })
  async getReferralInfo(@Request() req: AuthenticatedRequest) {
    return this.invitationsService.getUserReferralInfo(req.user.id);
  }

  @Get('history')
  @ApiOperation({ summary: 'Get referral history' })
  async getReferralHistory(
    @Request() req: AuthenticatedRequest,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 20,
  ) {
    return this.invitationsService.getReferralHistory(req.user.id, page, limit);
  }
}
