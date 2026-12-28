import { ClaimInviteDto } from '@modules/rewards/dto/invite.dto';
import { InvitesService } from '@modules/rewards/invites.service';
import { ScratchCardsService } from '@modules/rewards/scratch-cards.service';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

@ApiTags('Rewards')
@Controller('rewards')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class RewardsController {
  constructor(private readonly cards: ScratchCardsService) {}

  @Get()
  @ApiOperation({ summary: "The user's scratch cards" })
  list(@Req() req: AuthenticatedRequest) {
    return this.cards.list(req.user.id);
  }

  @Post(':id/scratch')
  @HttpCode(200)
  @ApiOperation({ summary: 'Open a scratch card; cash goes to the wallet' })
  scratch(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.cards.scratch(req.user.id, id);
  }
}

@ApiTags('Invites')
@Controller('invites')
@UseGuards(AuthGuard, RateLimitGuard)
@IsAuthenticated(true)
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Get('me')
  @ApiOperation({ summary: "The user's invite code, link and friends who joined" })
  mine(@Req() req: AuthenticatedRequest) {
    return this.invites.mine(req.user.id);
  }

  @Post('claim')
  @HttpCode(200)
  // Stops guessing codes.
  @RateLimit({ ttl: 3600, limit: 10, message: 'Too many tries, please wait an hour' })
  @ApiOperation({ summary: 'Enter the code of the person who invited you' })
  claim(@Body() body: ClaimInviteDto, @Req() req: AuthenticatedRequest) {
    return this.invites.claim(req.user.id, body.code);
  }
}
